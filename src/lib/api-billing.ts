import { createHmac, randomUUID } from "node:crypto";
import { type Db, type ClientSession, MongoServerError } from "mongodb";
import { getSigningSecret } from "./auth.ts";
import { reserveKeyCredits, refundKeyCredits, type AccessKeyDoc } from "./access-control.ts";
import {
  refundStandaloneKeyCredits,
  reserveStandaloneKeyCredits,
  resolveKeyRuntimeState,
  resolveWalletMode,
  type ApiKeyDoc,
  type KeyWalletMode,
} from "./api-keys.ts";
import { ApiError, invalid, publicFailure } from "./api-http.ts";
import type { OutboxEvent } from "./api-webhooks.ts";
import { openSecret, sealSecret } from "./sealed-secret.ts";

const DAY = 86400000;
const LEASE = 120000; // Longer than all billable route deadlines.
export const micros = (usd: number) => Math.round(usd * 1e6);
export const monthOf = (date: Date) => date.toISOString().slice(0, 7);
export function withinCap(key: ApiKeyDoc, usd: number, month: string) {
  const used = key.spendMonth === month ? key.spendMicros ?? 0 : 0;
  return !usd || key.monthlySpendLimitUsd == null || used + micros(usd) <= micros(key.monthlySpendLimitUsd);
}
export function withinLifetimeCap(key: Pick<ApiKeyDoc, "lifetimeSpendLimitUsd" | "totalSpentUsd">, usd: number) {
  return !usd || key.lifetimeSpendLimitUsd == null || micros(key.totalSpentUsd || 0) + micros(usd) <= micros(key.lifetimeSpendLimitUsd);
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => [k, canonical(v)]));
  return value;
}
function digest(value: unknown) {
  return createHmac("sha256", getSigningSecret()).update(JSON.stringify(canonical(value))).digest("hex");
}
export function operationIdentity(apiKeyId: string, endpoint: string, header: string | null, payload: unknown) {
  if (header !== null && !/^[A-Za-z0-9._:-]{1,128}$/.test(header)) invalid("Idempotency-Key must contain 1–128 letters, digits, periods, underscores, colons or hyphens.");
  const keyDigest = digest(["idempotency", apiKeyId, endpoint, header ?? randomUUID()]);
  return { _id: keyDigest, keyDigest, endpoint, apiKeyId, replayable: header !== null, payloadHash: digest(["payload", endpoint, payload]) };
}

type Identity = ReturnType<typeof operationIdentity>;
export interface Operation extends Identity {
  ownerId: string; requestId: string; action: string; month: string; reserved: number;
  balance: number | null; keyType: ApiKeyDoc["keyType"]; walletMode?: KeyWalletMode; multiplier?: number;
  state: "running" | "complete"; leaseUntil: Date; expiresAt?: Date;
  status?: number; receipt?: string;
}
type Business = { body: Record<string, unknown>; status: number };
export interface Execution { body: Record<string, unknown>; retailUsd: number; cacheHits?: number; resultCount?: number; cacheItems?: number }
const ops = (db: Db) => db.collection<Operation>("api_idempotency");
const transaction = <T>(db: Db, fn: (session: ClientSession) => Promise<T>) =>
  db.client.withSession(session => session.withTransaction(() => fn(session), { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }));

export function claimState(old: Operation | null, identity: Identity, now: Date) {
  if (!old || (old.state === "complete" && old.expiresAt && old.expiresAt <= now)) return "new";
  if (old.payloadHash !== identity.payloadHash) return "conflict";
  if (old.state === "complete") return "replay";
  return old.leaseUntil <= now ? "abandoned" : "running";
}

function replay(row: Operation): Business {
  const raw = row.receipt && openSecret(row.receipt, "receipt:" + row._id);
  if (!raw) throw new Error("Receipt unavailable");
  return { status: row.status!, body: JSON.parse(raw) };
}

async function settle(db: Db, session: ClientSession, op: Operation, outcome: Business, retailUsd: number) {
  const effectiveRetail = op.reserved ? Math.round(retailUsd * (op.multiplier ?? 1) * 1e6) / 1e6 : 0;
  const charge = op.reserved ? micros(effectiveRetail) / 1e6 : 0;
  const refund = (micros(op.reserved) - micros(charge)) / 1e6;
  if (refund < 0 || !Number.isFinite(refund) || charge < 0) throw new Error("Invalid settlement");
  let balance = op.balance;
  const keys = db.collection<ApiKeyDoc>("api_keys");
  if (refund > 0) {
    balance = op.walletMode === "standalone" || op.ownerId.startsWith("standalone:")
      ? await refundStandaloneKeyCredits(op.apiKeyId, refund, { db, session })
      : await refundKeyCredits(op.ownerId, refund, { db, session });
    await keys.updateOne({ _id: op.apiKeyId, spendMonth: op.month }, { $inc: { spendMicros: -micros(refund) } }, { session });
  }
  const success = outcome.status < 400;
  const body = success ? { ...outcome.body, ...(op.endpoint === "search" ? { totalCostUsd: charge } : {}), billing: { keyType: op.keyType, chargedUsd: charge, remainingBalanceUsd: balance } } : outcome.body;
  if (success) {
    const key = await keys.findOneAndUpdate({ _id: op.apiKeyId }, {
      $inc: { totalRequests: 1, totalSpentUsd: charge }, $set: { lastUsedAt: new Date() },
    }, { session, returnDocument: "after" });
    if (key?.webhookUrl && key.webhookVersion) {
      const now = new Date();
      await db.collection<OutboxEvent>("api_outbox").insertOne({
        _id: "evt_" + randomUUID(), apiKeyId: key._id, destinationVersion: key.webhookVersion,
        createdAt: now, availableAt: now, attempts: 0, deliveryState: "queued",
        payload: { endpoint: op.endpoint, action: op.action, requestId: op.requestId, chargedUsd: charge },
      }, { session });
    }
  }
  const receipt = op.replayable ? sealSecret(JSON.stringify(body), "receipt:" + op._id) : undefined;
  const updated = await ops(db).updateOne({ _id: op._id, requestId: op.requestId, state: "running" }, {
    $set: { state: "complete", status: outcome.status, expiresAt: new Date(Date.now() + DAY), ...(receipt ? { receipt } : {}) },
  }, { session });
  if (!updated.modifiedCount) throw new Error("Lost settlement lease");
  return { status: outcome.status, body };
}

const interrupted = () => ({ status: 503, body: { ok: false, code: "OPERATION_INTERRUPTED", error: "The operation was interrupted. Use a new idempotency key to try again." } });
export async function recoverAbandoned(db: Db, limit = 64) {
  const rows = await ops(db).find({ state: "running", leaseUntil: { $lte: new Date() } }).limit(limit).project<{ _id: string }>({ _id: 1 }).toArray();
  for (const row of rows) {
    await transaction(db, async session => {
      const op = await ops(db).findOne({ _id: row._id, state: "running", leaseUntil: { $lte: new Date() } }, { session });
      if (op) await settle(db, session, op, interrupted(), 0);
    });
  }
  return rows.length;
}

interface BillInput {
  db: Db; key: ApiKeyDoc; balance: number | null; endpoint: string; action: string;
  header: string | null; requestId: string; payload: unknown; maxUsd: number;
  execute: () => Promise<Execution>;
}

export async function bill(input: BillInput): Promise<Business & { replayed: boolean; charged: number; cacheHits?: number; cacheItems?: number; resultCount?: number }> {
  const { db, key } = input;
  const identity = operationIdentity(key._id, input.endpoint, input.header, input.payload);
  async function claim(session: ClientSession): Promise<{ op: Operation } | { business: Business }> {
    const now = new Date();
    const previous = await ops(db).findOne({ _id: identity._id }, { session });
    switch (claimState(previous, identity, now)) {
      case "conflict": throw new ApiError(409, "IDEMPOTENCY_CONFLICT", "This key was used with different input.");
      case "running": throw new ApiError(409, "IDEMPOTENCY_IN_PROGRESS", "This operation is still running.", {}, { "Retry-After": "2" });
      case "replay": return { business: replay(previous!) };
      case "abandoned": return { business: await settle(db, session, previous!, interrupted(), 0) };
    }
    const keys = db.collection<ApiKeyDoc>("api_keys");
    const live = await keys.findOne({ _id: key._id, keyDigest: key.keyDigest }, { session });
    if (!live) throw new ApiError(401, "INVALID_API_KEY", "API key not found or invalid.");
    const walletMode = resolveWalletMode(live);
    let ownerDoc: AccessKeyDoc | null = null;
    if (walletMode === "owner" && live.ownerKeyId !== "root" && live.ownerKeyId !== "global" && live.ownerKeyId !== "standalone") {
      ownerDoc = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: live.ownerKeyId }, { session });
    }
    const runtime = resolveKeyRuntimeState(live, ownerDoc, now);
    if (runtime.status !== "active") {
      throw new ApiError(runtime.errorStatus, runtime.errorCode, runtime.errorMessage, {
        keyStatus: runtime.status,
        ...(live.statusReason ? { reason: live.statusReason } : {}),
        ...(live.expiresAt ? { expiredAt: live.expiresAt.toISOString() } : {}),
      });
    }
    if (live.slidingDurationDays && !live.firstUsedAt) {
      const slidingExpiry = new Date(+now + live.slidingDurationDays * DAY);
      await keys.updateOne({ _id: live._id, firstUsedAt: null }, { $set: { firstUsedAt: now, expiresAt: slidingExpiry } }, { session });
      live.firstUsedAt = now;
      live.expiresAt = slidingExpiry;
    }
    const multiplier = live.priceMultiplier ?? 1;
    let reserved = walletMode === "unlimited" ? 0 : Math.round(input.maxUsd * multiplier * 1e6) / 1e6;
    let balance = runtime.balanceUsd;
    const month = monthOf(now);
    if (reserved) {
      if (!withinLifetimeCap(live, reserved)) throw new ApiError(402, "LIFETIME_SPEND_LIMIT", "Lifetime spend limit reached.");
      if (!withinCap(live, reserved, month)) throw new ApiError(402, "MONTHLY_SPEND_LIMIT", "Monthly spend limit reached.");
      const wallet = walletMode === "standalone"
        ? await reserveStandaloneKeyCredits(live._id, reserved, { db, session })
        : await reserveKeyCredits(live.ownerKeyId, reserved, { db, session });
      if (!wallet.reserved) throw new ApiError(402, "INSUFFICIENT_CREDITS", "Insufficient balance for this request.", { requiredUsd: reserved, balanceUsd: wallet.remainingCreditsUsd });
      balance = wallet.remainingCreditsUsd;
      if (balance === null) reserved = 0;
      if (reserved) {
        const used = live.spendMonth === month ? live.spendMicros ?? 0 : 0;
        await keys.updateOne({ _id: live._id }, { $set: { spendMonth: month, spendMicros: used + micros(reserved) } }, { session });
      }
    }
    const op: Operation = { ...identity, requestId: input.requestId, ownerId: walletMode === "standalone" ? `standalone:${live._id}` : live.ownerKeyId, action: input.action,
      state: "running", month, keyType: live.keyType, walletMode, multiplier, reserved, balance, leaseUntil: new Date(+now + LEASE) };
    if (previous) await ops(db).replaceOne({ _id: identity._id }, op, { session });
    else await ops(db).insertOne(op, { session });
    return { op };
  }

  let claimed;
  try { claimed = await transaction(db, claim); }
  catch (err) {
    if (!(err instanceof MongoServerError) || err.code !== 11000) throw err;
    claimed = await transaction(db, claim);
  }
  if ("business" in claimed) return { ...claimed.business, replayed: true, charged: 0 };
  const op = claimed.op;
  async function finish(outcome: Business, usd: number) {
    return transaction(db, async session => {
      const current = await ops(db).findOne({ _id: op._id, requestId: op.requestId }, { session });
      if (!current || current.state !== "running") {
        if (current?.replayable) return replay(current);
        return interrupted();
      }
      return settle(db, session, op, outcome, usd);
    });
  }
  try {
    const result = await input.execute();
    const business = await finish({ status: 200, body: result.body }, result.retailUsd);
    const charged = business.status === 200 && op.reserved ? Math.round(result.retailUsd * (op.multiplier ?? 1) * 1e6) / 1e6 : 0;
    return { ...business, replayed: false, charged, cacheHits: result.cacheHits, cacheItems: result.cacheItems, resultCount: result.resultCount };
  } catch (err) {
    const failure = publicFailure(err);
    const business = await finish({ status: failure.status, body: failure.body }, 0);
    return { ...business, replayed: false, charged: 0 };
  }
}
