import type { ClientSession, Db } from "mongodb";
import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import {
  createSignedSessionToken,
  digestAccessPasscode,
  getClientIp,
  isPasscodeRequired,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SEC,
  type SessionRole,
  verifyControlPasscode,
  verifyPasscode,
  verifySignedSessionToken,
} from "./auth.ts";
import { getMongoDb, hasMongoDb } from "./mongo.ts";
import { ALL_OFFER_IDS, FREE_TIER_OFFERS, sanitizeOffers, type OfferId } from "./offers.ts";

export type PassKind = "none" | "weekly" | "monthly" | "yearly" | "lifetime";

export interface AccessKeyDoc {
  _id: string;
  clientId?: string;
  fullName?: string;
  email?: string;
  label: string;
  codeDigest: string;
  codePreview: string;
  allowedOffers: OfferId[];
  maxSessions: number;
  creditsUsd: number | null;
  cliWalletApproved?: boolean;
  cliWalletApprovedAt?: Date | null;
  planTier?: string;
  passType?: PassKind;
  passExpiresAt?: Date | null;
  passDailyLimit?: number | null;
  maxQueryLimit?: number;
  maxBatchSize?: number;
  freeApiKeySlots?: number;
  dailyFreeLimit?: number | null;
  dailyFreeUsed?: number;
  dailyFreeDate?: string;
  active: boolean;
  source: "vault" | "oxapay" | "free";
  referralCode?: string;
  buyerEmail?: string;
  createdAt: Date;
  expiresAt?: Date | null;
}

export interface SessionDoc {
  _id: string;
  keyId: string;
  role: SessionRole;
  userAgentShort: string;
  ipHash: string;
  credentialDigest?: string;
  sessionKind?: "cli";
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

export interface SessionContext {
  authenticated: boolean;
  kicked?: boolean;
  sessionKind?: "cli";
  cliWalletApproved?: boolean;
  sessionId?: string;
  keyId?: string;
  clientId?: string;
  fullName?: string;
  email?: string;
  role: "anon" | SessionRole;
  label?: string;
  planTier?: string;
  passType?: PassKind;
  passActive?: boolean;
  passExpiresAt?: string | null;
  accountExpiresAt?: string | null;
  maxSessions?: number | null;
  maxQueryLimit?: number;
  maxBatchSize?: number;
  freeApiKeySlots?: number;
  allowedOffers: OfferId[];
  creditsUsd: number | null;
  dailyFreeLimit: number | null;
  dailyFreeEffectiveLimit: number | null;
  dailyFreeUsed: number;
  dailyFreeRemaining: number | null;
}

export type PasscodeLoginResult =
  | {
      ok: true;
      token: string;
      role: SessionRole;
      clientId?: string;
      fullName?: string;
      email?: string;
      planTier?: string;
      passType?: PassKind;
      passActive?: boolean;
      passExpiresAt?: string | null;
      maxQueryLimit?: number;
      maxBatchSize?: number;
      freeApiKeySlots?: number;
      allowedOffers: OfferId[];
      creditsUsd: number | null;
      dailyFreeLimit: number | null;
      dailyFreeEffectiveLimit: number | null;
      dailyFreeUsed: number;
      dailyFreeRemaining: number | null;
      label?: string;
      autoRoute: "lookup" | "vault";
      evictedOldest?: boolean;
    }
  | {
      ok: false;
      status: number;
      error: string;
      conflict?: boolean;
      activeCount?: number;
      maxSessions?: number;
      oldestJoinedAt?: string;
    };

function makeAnonContext(kicked = false): SessionContext {
  return {
    authenticated: false,
    ...(kicked ? { kicked: true } : {}),
    role: "anon",
    allowedOffers: [],
    creditsUsd: null,
    dailyFreeLimit: null,
    dailyFreeEffectiveLimit: null,
    dailyFreeUsed: 0,
    dailyFreeRemaining: null,
  };
}

function makeSystemContext(role: "root" | "std", sessionId?: string, keyId?: string): SessionContext {
  return {
    authenticated: true,
    ...(sessionId ? { sessionId } : {}),
    ...(keyId ? { keyId } : {}),
    role,
    label: role === "root" ? "System Control" : "Global Access",
    planTier: role === "root" ? "root" : "global",
    passType: "lifetime",
    passActive: true,
    passExpiresAt: null,
    maxQueryLimit: 10000,
    maxBatchSize: 25,
    freeApiKeySlots: 10,
    allowedOffers: [...ALL_OFFER_IDS],
    creditsUsd: null,
    dailyFreeLimit: null,
    dailyFreeEffectiveLimit: null,
    dailyFreeUsed: 0,
    dailyFreeRemaining: null,
  };
}

function hashIp(ip: string): string {
  return crypto.createHash("sha256").update(ip).digest("hex").slice(0, 12);
}

function makeCodePreview(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 4) return "••••";
  return `${clean.slice(0, 2)}••••${clean.slice(-3)}`;
}

export function getTodayUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getGlobalFreeDailyLimit(): number {
  const raw = (process.env.FREE_DAILY_SEARCHES ?? "").trim();
  if (!raw) return 5;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 5;
  return Math.max(0, Math.min(1000, Math.floor(parsed)));
}

export function generateRandomPasscode(prefix = "OX"): string {
  const bytes = crypto.randomBytes(6).toString("hex").toUpperCase();
  return `${prefix}-${bytes.slice(0, 4)}-${bytes.slice(4, 8)}-${bytes.slice(8, 12)}`;
}

export function generateClientId(): string {
  return `CL-${crypto.randomInt(100000, 999999)}`;
}

export function normalizeClientId(raw?: string): string {
  return (raw || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
}

export function normalizeEmail(raw?: string): string {
  return (raw || "").trim().toLowerCase().slice(0, 140);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function deriveLegacyClientId(doc: AccessKeyDoc): string {
  if (doc.clientId) return doc.clientId;
  return `CL-${doc._id.replace(/^key_/, "").slice(0, 6).toUpperCase()}`;
}

export function isPassCurrentlyActive(
  doc: Pick<AccessKeyDoc, "passType" | "passExpiresAt">,
  nowMs: number = Date.now()
): boolean {
  if (!doc.passType || doc.passType === "none") return false;
  if (doc.passType === "lifetime") return true;
  if (!doc.passExpiresAt) return false;
  return doc.passExpiresAt.getTime() > nowMs;
}

export function computeFreeQuotaState(
  doc: Pick<AccessKeyDoc, "dailyFreeLimit" | "dailyFreeUsed" | "dailyFreeDate" | "passType" | "passExpiresAt" | "passDailyLimit">
) {
  const today = getTodayUtcDateKey();
  const passActive = isPassCurrentlyActive(doc);
  const limit =
    passActive && typeof doc.passDailyLimit === "number" && Number.isFinite(doc.passDailyLimit)
      ? Math.max(0, Math.floor(doc.passDailyLimit))
      : typeof doc.dailyFreeLimit === "number" && Number.isFinite(doc.dailyFreeLimit)
        ? Math.max(0, Math.floor(doc.dailyFreeLimit))
        : getGlobalFreeDailyLimit();
  const used = doc.dailyFreeDate === today ? Math.max(0, Math.floor(doc.dailyFreeUsed ?? 0)) : 0;
  const remaining = Math.max(0, limit - used);
  return {
    passActive,
    dailyFreeLimit: typeof doc.dailyFreeLimit === "number" ? doc.dailyFreeLimit : null,
    dailyFreeEffectiveLimit: limit,
    dailyFreeUsed: used,
    dailyFreeRemaining: remaining,
  };
}

function buildKeySessionContext(keyDoc: AccessKeyDoc, sessionId?: string): SessionContext {
  const quota = computeFreeQuotaState(keyDoc);
  return {
    authenticated: true,
    ...(sessionId ? { sessionId } : {}),
    keyId: keyDoc._id,
    clientId: deriveLegacyClientId(keyDoc),
    fullName: keyDoc.fullName || keyDoc.label,
    email: keyDoc.email || keyDoc.buyerEmail || "",
    role: "key",
    label: keyDoc.fullName || keyDoc.label,
    planTier: keyDoc.planTier || (keyDoc.source === "free" ? "free" : "custom"),
    passType: keyDoc.passType || "none",
    passActive: quota.passActive,
    passExpiresAt: keyDoc.passExpiresAt ? keyDoc.passExpiresAt.toISOString() : null,
    accountExpiresAt: keyDoc.expiresAt ? keyDoc.expiresAt.toISOString() : null,
    maxSessions: typeof keyDoc.maxSessions === "number" ? keyDoc.maxSessions : null,
    maxQueryLimit: typeof keyDoc.maxQueryLimit === "number" ? keyDoc.maxQueryLimit : 10000,
    maxBatchSize: typeof keyDoc.maxBatchSize === "number" ? keyDoc.maxBatchSize : 25,
    freeApiKeySlots: Math.max(0, keyDoc.freeApiKeySlots ?? 0),
    allowedOffers: sanitizeOffers(keyDoc.allowedOffers),
    creditsUsd: typeof keyDoc.creditsUsd === "number" ? keyDoc.creditsUsd : null,
    cliWalletApproved: keyDoc.cliWalletApproved === true,
    dailyFreeLimit: quota.dailyFreeLimit,
    dailyFreeEffectiveLimit: quota.dailyFreeEffectiveLimit,
    dailyFreeUsed: quota.dailyFreeUsed,
    dailyFreeRemaining: quota.dailyFreeRemaining,
  };
}

/** Validate passcode, optionally verify Client ID, enforce max concurrent logins, and mint signed cookie token. */
export async function authenticateWithPasscode(params: {
  passcode: string;
  clientId?: string;
  forceEvict?: boolean;
  ip?: string;
  userAgent?: string;
  sessionKind?: "cli";
}): Promise<PasscodeLoginResult> {
  const raw = params.passcode.trim();
  const suppliedClientId = normalizeClientId(params.clientId);
  if (!raw) {
    return { ok: false, status: 400, error: "Enter a passcode." };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SEC * 1000);
  const sid = crypto.randomBytes(16).toString("hex");
  const uaShort = (params.userAgent || "browser").slice(0, 80);
  const ipHash = hashIp(params.ip || "local");
  const db = hasMongoDb() ? await getMongoDb() : null;

  // 1. Control passcode -> auto-routes directly to Vault workspace
  if (!suppliedClientId && verifyControlPasscode(raw)) {
    if (db) {
      await db.collection<SessionDoc>("sessions").insertOne({
        _id: sid,
        keyId: "root",
        role: "root",
        userAgentShort: uaShort,
        ipHash,
        createdAt: now,
        lastSeenAt: now,
        expiresAt,
      });
    }
    const sys = makeSystemContext("root", sid, "root");
    return {
      ok: true,
      token: createSignedSessionToken({ sid, kid: "root", r: "root" }),
      role: "root",
      planTier: sys.planTier,
      passType: sys.passType,
      passActive: sys.passActive,
      passExpiresAt: null,
      maxQueryLimit: 10000,
      maxBatchSize: 25,
      freeApiKeySlots: 10,
      allowedOffers: sys.allowedOffers,
      creditsUsd: null,
      dailyFreeLimit: null,
      dailyFreeEffectiveLimit: null,
      dailyFreeUsed: 0,
      dailyFreeRemaining: null,
      label: sys.label,
      autoRoute: "vault",
    };
  }

  // 2. Global passcode -> standard full access
  if (!suppliedClientId && verifyPasscode(raw)) {
    if (db) {
      await db.collection<SessionDoc>("sessions").insertOne({
        _id: sid,
        keyId: "global",
        role: "std",
        userAgentShort: uaShort,
        ipHash,
        createdAt: now,
        lastSeenAt: now,
        expiresAt,
      });
    }
    const sys = makeSystemContext("std", sid, "global");
    return {
      ok: true,
      token: createSignedSessionToken({ sid, kid: "global", r: "std" }),
      role: "std",
      planTier: sys.planTier,
      passType: sys.passType,
      passActive: sys.passActive,
      passExpiresAt: null,
      maxQueryLimit: 10000,
      maxBatchSize: 25,
      freeApiKeySlots: 10,
      allowedOffers: sys.allowedOffers,
      creditsUsd: null,
      dailyFreeLimit: null,
      dailyFreeEffectiveLimit: null,
      dailyFreeUsed: 0,
      dailyFreeRemaining: null,
      label: sys.label,
      autoRoute: "lookup",
    };
  }

  // 3. Dynamic MongoDB custom / paid / free-tier / pass passcodes
  if (!db) {
    return { ok: false, status: 401, error: "Invalid passcode." };
  }

  const codeDigest = digestAccessPasscode(raw);
  const keyDoc = await db.collection<AccessKeyDoc>("access_keys").findOne({ codeDigest });
  if (!keyDoc || !keyDoc.active) {
    return { ok: false, status: 401, error: "Invalid or revoked passcode." };
  }
  const actualClientId = deriveLegacyClientId(keyDoc);
  if (suppliedClientId && suppliedClientId !== actualClientId) {
    return { ok: false, status: 401, error: "Client ID does not match this passcode." };
  }
  if (keyDoc.expiresAt && keyDoc.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, status: 401, error: "Passcode expired." };
  }

  const sessionsCol = db.collection<SessionDoc>("sessions");
  await sessionsCol.deleteMany({ keyId: keyDoc._id, expiresAt: { $lte: now } });

  let evictedOldest = false;
  const maxSessions = typeof keyDoc.maxSessions === "number" ? keyDoc.maxSessions : 2;
  if (maxSessions > 0) {
    const activeSessions = await sessionsCol
      .find({ keyId: keyDoc._id, expiresAt: { $gt: now } })
      .sort({ createdAt: 1 })
      .toArray();

    if (activeSessions.length >= maxSessions) {
      if (!params.forceEvict) {
        return {
          ok: false,
          status: 409,
          conflict: true,
          activeCount: activeSessions.length,
          maxSessions,
          oldestJoinedAt: activeSessions[0].createdAt.toISOString(),
          error: `${activeSessions.length} users are already logged in on this passcode.`,
        };
      }
      const evictCount = activeSessions.length - maxSessions + 1;
      const toEvictIds = activeSessions.slice(0, evictCount).map((s) => s._id);
      if (toEvictIds.length > 0) {
        await sessionsCol.deleteMany({ _id: { $in: toEvictIds } });
        evictedOldest = true;
      }
    }
  }

  await sessionsCol.insertOne({
    _id: sid,
    keyId: keyDoc._id,
    role: "key",
    userAgentShort: uaShort,
    ipHash,
    credentialDigest: keyDoc.codeDigest,
    ...(params.sessionKind ? { sessionKind: params.sessionKind } : {}),
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  });

  const ctx = buildKeySessionContext(keyDoc, sid);
  return {
    ok: true,
    token: createSignedSessionToken({ sid, kid: keyDoc._id, r: "key" }),
    role: "key",
    clientId: ctx.clientId,
    fullName: ctx.fullName,
    email: ctx.email,
    planTier: ctx.planTier,
    passType: ctx.passType,
    passActive: ctx.passActive,
    passExpiresAt: ctx.passExpiresAt,
    maxQueryLimit: ctx.maxQueryLimit,
    maxBatchSize: ctx.maxBatchSize,
    freeApiKeySlots: ctx.freeApiKeySlots,
    allowedOffers: ctx.allowedOffers,
    creditsUsd: ctx.creditsUsd,
    dailyFreeLimit: ctx.dailyFreeLimit,
    dailyFreeEffectiveLimit: ctx.dailyFreeEffectiveLimit,
    dailyFreeUsed: ctx.dailyFreeUsed,
    dailyFreeRemaining: ctx.dailyFreeRemaining,
    label: ctx.label,
    autoRoute: "lookup",
    evictedOldest,
  };
}

/** Verify token + MongoDB live session presence + live feature permissions, passes & daily quota. */
export async function resolveSessionFromToken(token?: string | null): Promise<SessionContext> {
  if (!isPasscodeRequired()) {
    return makeSystemContext("std");
  }

  const parsed = verifySignedSessionToken(token);
  if (!parsed) {
    return makeAnonContext(false);
  }

  const db = hasMongoDb() ? await getMongoDb() : null;
  if (db) {
    const now = new Date();
    const liveSess = await db.collection<SessionDoc>("sessions").findOne({
      _id: parsed.sid,
      expiresAt: { $gt: now },
    });
    if (!liveSess) {
      return makeAnonContext(true);
    }

    if (parsed.r === "key") {
      const keyDoc = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: parsed.kid });
      if (!keyDoc || !keyDoc.active || (liveSess.credentialDigest && liveSess.credentialDigest !== keyDoc.codeDigest) || (keyDoc.expiresAt && keyDoc.expiresAt.getTime() <= now.getTime())) {
        await db.collection<SessionDoc>("sessions").deleteOne({ _id: parsed.sid }).catch(() => undefined);
        return makeAnonContext(true);
      }
      return { ...buildKeySessionContext(keyDoc, parsed.sid), ...(liveSess.sessionKind === "cli" ? { sessionKind: "cli" as const } : {}) };
    }

    return makeSystemContext(parsed.r, parsed.sid, parsed.kid);
  }

  if (parsed.r === "key") {
    return makeAnonContext(false);
  }

  return makeSystemContext(parsed.r, parsed.sid, parsed.kid);
}

export async function resolveSessionFromRequest(req: NextRequest): Promise<SessionContext> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const authHeader = req.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token && bearer && verifyControlPasscode(bearer)) return makeSystemContext("root");
  if (!token && bearer && verifyPasscode(bearer)) return makeSystemContext("std");
  if (!token && !bearer) return makeAnonContext(false);
  const context = await resolveSessionFromToken(token || bearer);
  // A CLI session only permits the free-account CLI routes; it cannot manage keys or use web billing.
  if (context.sessionKind === "cli" && req.nextUrl.pathname !== "/api/cli/search") return makeAnonContext(false);
  return context;
}

export async function revokeSessionByToken(token?: string | null): Promise<void> {
  const parsed = verifySignedSessionToken(token);
  if (!parsed || !hasMongoDb()) return;
  const db = await getMongoDb();
  if (db) {
    await db.collection<SessionDoc>("sessions").deleteOne({ _id: parsed.sid }).catch(() => undefined);
  }
}

/** Atomically consume `units` from today's free or active Time Pass daily allowance. */
export async function consumeDailyFreeQuota(
  keyId: string,
  units = 1
): Promise<{ consumed: boolean; dailyFreeRemaining: number; dailyFreeEffectiveLimit: number }> {
  const globalLimit = getGlobalFreeDailyLimit();
  if (!hasMongoDb() || units <= 0) {
    return { consumed: false, dailyFreeRemaining: 0, dailyFreeEffectiveLimit: globalLimit };
  }
  const db = await getMongoDb();
  if (!db) {
    return { consumed: false, dailyFreeRemaining: 0, dailyFreeEffectiveLimit: globalLimit };
  }

  const now = new Date();
  const today = getTodayUtcDateKey();

  const effectiveLimitExpr = {
    $cond: [
      {
        $and: [
          { $in: [{ $ifNull: ["$passType", "none"] }, ["weekly", "monthly", "yearly", "lifetime"]] },
          {
            $or: [
              { $eq: [{ $ifNull: ["$passType", "none"] }, "lifetime"] },
              { $gt: [{ $ifNull: ["$passExpiresAt", new Date(0)] }, now] },
            ],
          },
          { $ne: [{ $ifNull: ["$passDailyLimit", null] }, null] },
        ],
      },
      "$passDailyLimit",
      { $ifNull: ["$dailyFreeLimit", globalLimit] },
    ],
  };

  const updated = await db.collection<AccessKeyDoc>("access_keys").findOneAndUpdate(
    {
      _id: keyId,
      active: true,
      $expr: {
        $lte: [
          {
            $add: [
              { $cond: [{ $eq: ["$dailyFreeDate", today] }, { $ifNull: ["$dailyFreeUsed", 0] }, 0] },
              units,
            ],
          },
          effectiveLimitExpr,
        ],
      },
    },
    [
      {
        $set: {
          dailyFreeUsed: {
            $add: [
              { $cond: [{ $eq: ["$dailyFreeDate", today] }, { $ifNull: ["$dailyFreeUsed", 0] }, 0] },
              units,
            ],
          },
          dailyFreeDate: today,
        },
      },
    ],
    { returnDocument: "after" }
  );

  if (updated) {
    const q = computeFreeQuotaState(updated);
    return {
      consumed: true,
      dailyFreeRemaining: q.dailyFreeRemaining,
      dailyFreeEffectiveLimit: q.dailyFreeEffectiveLimit,
    };
  }

  const current = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: keyId });
  const q = current
    ? computeFreeQuotaState(current)
    : { dailyFreeRemaining: 0, dailyFreeEffectiveLimit: globalLimit };
  return {
    consumed: false,
    dailyFreeRemaining: q.dailyFreeRemaining,
    dailyFreeEffectiveLimit: q.dailyFreeEffectiveLimit,
  };
}

export async function refundDailyFreeQuota(keyId: string, units = 1): Promise<number | null> {
  if (!hasMongoDb() || units <= 0) return null;
  const db = await getMongoDb();
  if (!db) return null;
  const today = getTodayUtcDateKey();
  const updated = await db.collection<AccessKeyDoc>("access_keys").findOneAndUpdate(
    { _id: keyId, dailyFreeDate: today },
    [
      {
        $set: {
          dailyFreeUsed: {
            $max: [0, { $subtract: [{ $ifNull: ["$dailyFreeUsed", 0] }, units] }],
          },
        },
      },
    ],
    { returnDocument: "after" }
  );
  if (!updated) return null;
  return computeFreeQuotaState(updated).dailyFreeRemaining;
}

/** Atomically reserve & deduct retail USD credits (safe under parallel API/web calls). */
export async function reserveKeyCredits(
  keyId: string,
  amountUsd: number,
  tx?: { db: Db; session: ClientSession },
  requireCliApproval = false
): Promise<{ reserved: boolean; remainingCreditsUsd: number | null; approvalRequired?: boolean }> {
  if ((!tx && !hasMongoDb()) || amountUsd <= 0) return { reserved: true, remainingCreditsUsd: null };
  const db = tx?.db ?? await getMongoDb();
  if (!db) return { reserved: false, remainingCreditsUsd: 0 };

  const existing = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: keyId }, { session: tx?.session });
  if (!existing || !existing.active) return { reserved: false, remainingCreditsUsd: 0 };
  if (existing.creditsUsd === null) return { reserved: true, remainingCreditsUsd: null };
  if (requireCliApproval && existing.cliWalletApproved !== true) return { reserved: false, remainingCreditsUsd: existing.creditsUsd ?? 0, approvalRequired: true };

  const updated = await db.collection<AccessKeyDoc>("access_keys").findOneAndUpdate(
    {
      _id: keyId,
      active: true,
      ...(requireCliApproval ? { cliWalletApproved: true } : {}),
      creditsUsd: { $ne: null },
      $expr: { $gte: [tx ? { $round: ["$creditsUsd", 6] } : { $add: ["$creditsUsd", 1e-6] }, amountUsd] },
    },
    [
      {
        $set: {
          creditsUsd: {
            $max: [0, { $round: [{ $subtract: ["$creditsUsd", amountUsd] }, 6] }],
          },
        },
      },
    ],
    { returnDocument: "after", session: tx?.session }
  );

  if (!updated) {
    if (requireCliApproval) {
      const current = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: keyId }, { session: tx?.session });
      if (current?.active && current.creditsUsd !== null && current.cliWalletApproved !== true)
        return { reserved: false, remainingCreditsUsd: current.creditsUsd ?? 0, approvalRequired: true };
    }
    return { reserved: false, remainingCreditsUsd: existing.creditsUsd ?? 0 };
  }
  return { reserved: true, remainingCreditsUsd: updated.creditsUsd ?? 0 };
}

export async function refundKeyCredits(keyId: string, amountUsd: number, tx?: { db: Db; session: ClientSession }): Promise<number | null> {
  if ((!tx && !hasMongoDb()) || amountUsd <= 0) return null;
  const db = tx?.db ?? await getMongoDb();
  if (!db) return null;
  const updated = await db.collection<AccessKeyDoc>("access_keys").findOneAndUpdate(
    { _id: keyId, creditsUsd: { $ne: null } },
    [
      {
        $set: {
          creditsUsd: { $round: [{ $add: [{ $ifNull: ["$creditsUsd", 0] }, amountUsd] }, 6] },
        },
      },
    ],
    { returnDocument: "after", session: tx?.session }
  );
  return typeof updated?.creditsUsd === "number" ? updated.creditsUsd : null;
}

export async function deductKeyCredits(keyId: string, amountUsd: number): Promise<number | null> {
  const res = await reserveKeyCredits(keyId, amountUsd);
  return res.reserved ? res.remainingCreditsUsd : null;
}

export async function adjustAccessKeyCredits(keyId: string, deltaUsd: number): Promise<number> {
  const db = await getMongoDb();
  if (!db) throw new Error("MongoDB unavailable.");
  if (!Number.isFinite(deltaUsd) || Math.abs(deltaUsd) > 10_000) {
    throw new Error("Invalid credit adjustment amount.");
  }

  const updated = await db.collection<AccessKeyDoc>("access_keys").findOneAndUpdate(
    { _id: keyId },
    [
      {
        $set: {
          creditsUsd: {
            $max: [
              0,
              {
                $round: [{ $add: [{ $ifNull: ["$creditsUsd", 0] }, deltaUsd] }, 4],
              },
            ],
          },
        },
      },
    ],
    { returnDocument: "after" }
  );
  if (!updated) throw new Error("Key not found.");
  return typeof updated.creditsUsd === "number" ? updated.creditsUsd : 0;
}

async function allocateUniqueClientId(preferred?: string): Promise<string> {
  const db = await getMongoDb();
  const custom = normalizeClientId(preferred);
  if (custom) {
    if (db) {
      const clash = await db.collection<AccessKeyDoc>("access_keys").findOne({ clientId: custom });
      if (clash) throw new Error(`Client ID "${custom}" is already assigned.`);
    }
    return custom;
  }

  for (let i = 0; i < 6; i++) {
    const candidate = generateClientId();
    if (!db) return candidate;
    const clash = await db.collection<AccessKeyDoc>("access_keys").findOne({ clientId: candidate });
    if (!clash) return candidate;
  }
  return `CL-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export function normalizeReferralCode(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const clean = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 32);
  return clean || undefined;
}

export async function createAccessKeyRecord(input: {
  fullName?: string;
  email?: string;
  label?: string;
  clientId?: string;
  customPasscode?: string;
  allowedOffers: OfferId[];
  maxSessions?: number;
  creditsUsd?: number | null;
  planTier?: string;
  passType?: PassKind;
  passExpiresAt?: Date | null;
  passDailyLimit?: number | null;
  maxQueryLimit?: number;
  maxBatchSize?: number;
  freeApiKeySlots?: number;
  dailyFreeLimit?: number | null;
  source?: "vault" | "oxapay" | "free";
  referralCode?: string;
  buyerEmail?: string;
}): Promise<{ key: Omit<AccessKeyDoc, "codeDigest">; passcode: string }> {
  const db = await getMongoDb();
  if (!db) {
    throw new Error("MongoDB is required to store dynamic passcodes.");
  }

  const cleanFullName = (input.fullName || input.label || "").trim().slice(0, 80);
  const cleanEmail = normalizeEmail(input.email || input.buyerEmail || "");
  if (input.source === "vault") {
    if (cleanFullName.length < 2) {
      throw new Error("Full Name is required (min 2 characters).");
    }
    if (!isValidEmail(cleanEmail)) {
      throw new Error("Valid Client Email is required.");
    }
  }

  const passcode = (input.customPasscode || "").trim() || generateRandomPasscode("OX");
  if (verifyPasscode(passcode) || verifyControlPasscode(passcode)) {
    throw new Error("Passcode collides with a reserved system password.");
  }

  const codeDigest = digestAccessPasscode(passcode);
  const existing = await db.collection<AccessKeyDoc>("access_keys").findOne({ codeDigest });
  if (existing) {
    throw new Error("This passcode already exists. Choose a different passcode.");
  }

  const clientId = await allocateUniqueClientId(input.clientId);
  const dailyFreeLimit =
    typeof input.dailyFreeLimit === "number" && Number.isFinite(input.dailyFreeLimit)
      ? Math.max(0, Math.min(10000, Math.floor(input.dailyFreeLimit)))
      : null;

  const doc: AccessKeyDoc = {
    _id: `key_${crypto.randomBytes(6).toString("hex")}`,
    clientId,
    fullName: cleanFullName || "Client Account",
    email: cleanEmail,
    label: (input.label || cleanFullName || "Scoped Key").trim().slice(0, 60),
    codeDigest,
    codePreview: makeCodePreview(passcode),
    allowedOffers: sanitizeOffers(input.allowedOffers),
    maxSessions: Math.max(0, Math.min(25, Math.round(input.maxSessions ?? 2))),
    creditsUsd: typeof input.creditsUsd === "number" ? Math.max(0, Math.round(input.creditsUsd * 100) / 100) : null,
    planTier: input.planTier || (input.source === "free" ? "free" : "custom"),
    passType: input.passType || "none",
    passExpiresAt: input.passExpiresAt ?? null,
    passDailyLimit: input.passDailyLimit ?? null,
    maxQueryLimit: input.maxQueryLimit ?? 10000,
    maxBatchSize: input.maxBatchSize ?? 25,
    freeApiKeySlots: Math.max(0, input.freeApiKeySlots ?? 0),
    dailyFreeLimit,
    dailyFreeUsed: 0,
    dailyFreeDate: getTodayUtcDateKey(),
    active: true,
    source: input.source || "vault",
    ...(normalizeReferralCode(input.referralCode) ? { referralCode: normalizeReferralCode(input.referralCode) } : {}),
    ...(cleanEmail ? { buyerEmail: cleanEmail } : {}),
    createdAt: new Date(),
    expiresAt: null,
  };

  await db.collection<AccessKeyDoc>("access_keys").insertOne(doc);
  const { codeDigest: _omit, ...safe } = doc;
  return { key: safe, passcode };
}

/** Register a new verified user directly onto the Free Tier with daily quota & locked Batch/Exports. */
export async function registerFreeClientAccount(params: {
  fullName: string;
  email: string;
  referralCode?: string;
  ip?: string;
  userAgent?: string;
}): Promise<{
  key: Omit<AccessKeyDoc, "codeDigest">;
  passcode: string;
  token: string;
  dailyFreeEffectiveLimit: number;
  dailyFreeRemaining: number;
}> {
  const fullName = params.fullName.trim().slice(0, 80);
  const email = normalizeEmail(params.email);
  if (fullName.length < 2) {
    throw new Error("Enter your full name (at least 2 characters).");
  }
  if (!isValidEmail(email)) {
    throw new Error("Enter a valid email address.");
  }

  const db = await getMongoDb();
  if (!db) {
    throw new Error("Account database unavailable.");
  }

  const existingFree = await db
    .collection<AccessKeyDoc>("access_keys")
    .findOne({ email, source: "free" });
  if (existingFree) {
    throw new Error("A free account is already registered with this email. Sign in under Existing User.");
  }

  const created = await createAccessKeyRecord({
    fullName,
    email,
    label: fullName,
    allowedOffers: [...FREE_TIER_OFFERS],
    maxSessions: 2,
    creditsUsd: 0,
    planTier: "free",
    passType: "none",
    maxQueryLimit: 100,
    maxBatchSize: 1,
    freeApiKeySlots: 0,
    dailyFreeLimit: null,
    source: "free",
    ...(params.referralCode ? { referralCode: params.referralCode } : {}),
    buyerEmail: email,
  });

  const now = new Date();
  const sid = crypto.randomBytes(16).toString("hex");
  await db.collection<SessionDoc>("sessions").insertOne({
    _id: sid,
    keyId: created.key._id,
    role: "key",
    credentialDigest: digestAccessPasscode(created.passcode),
    userAgentShort: (params.userAgent || "browser").slice(0, 80),
    ipHash: hashIp(params.ip || "local"),
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_TTL_SEC * 1000),
  });

  const quota = computeFreeQuotaState(created.key);
  return {
    key: created.key,
    passcode: created.passcode,
    token: createSignedSessionToken({ sid, kid: created.key._id, r: "key" }),
    dailyFreeEffectiveLimit: quota.dailyFreeEffectiveLimit,
    dailyFreeRemaining: quota.dailyFreeRemaining,
  };
}

export async function listAccessKeysWithSessions() {
  const db = await getMongoDb();
  if (!db) return [];
  const now = new Date();
  const [keys, activeSessions] = await Promise.all([
    db.collection<AccessKeyDoc>("access_keys").find({}).sort({ createdAt: -1 }).limit(150).toArray(),
    db
      .collection<SessionDoc>("sessions")
      .find({ expiresAt: { $gt: now } })
      .sort({ createdAt: 1 })
      .toArray(),
  ]);

  const byKey = new Map<string, SessionDoc[]>();
  for (const s of activeSessions) {
    const arr = byKey.get(s.keyId) || [];
    arr.push(s);
    byKey.set(s.keyId, arr);
  }

  return keys.map((k) => {
    const quota = computeFreeQuotaState(k);
    return {
      id: k._id,
      clientId: deriveLegacyClientId(k),
      fullName: k.fullName || k.label,
      email: k.email || k.buyerEmail || "",
      label: k.label,
      codePreview: k.codePreview,
      allowedOffers: k.allowedOffers,
      maxSessions: k.maxSessions,
      creditsUsd: k.creditsUsd,
      planTier: k.planTier || (k.source === "free" ? "free" : "custom"),
      passType: k.passType || "none",
      passActive: quota.passActive,
      passExpiresAt: k.passExpiresAt ? k.passExpiresAt.toISOString() : null,
      passDailyLimit: k.passDailyLimit ?? null,
      maxQueryLimit: k.maxQueryLimit ?? 10000,
      maxBatchSize: k.maxBatchSize ?? 25,
      freeApiKeySlots: k.freeApiKeySlots ?? 0,
      dailyFreeLimit: quota.dailyFreeLimit,
      dailyFreeEffectiveLimit: quota.dailyFreeEffectiveLimit,
      dailyFreeUsed: quota.dailyFreeUsed,
      dailyFreeRemaining: quota.dailyFreeRemaining,
      active: k.active,
      source: k.source,
      buyerEmail: k.buyerEmail || k.email || null,
      createdAt: k.createdAt.toISOString(),
      sessions: (byKey.get(k._id) || []).map((s) => ({
        sessionId: s._id,
        userAgentShort: s.userAgentShort,
        ipHash: s.ipHash,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  });
}

export async function updateAccessKeyRecord(input: {
  keyId: string;
  fullName?: string;
  email?: string;
  label?: string;
  clientId?: string;
  active?: boolean;
  allowedOffers?: OfferId[];
  maxSessions?: number;
  creditsUsd?: number | null;
  planTier?: string;
  passType?: PassKind;
  passExpiresAt?: Date | null;
  passDailyLimit?: number | null;
  maxQueryLimit?: number;
  maxBatchSize?: number;
  freeApiKeySlots?: number;
  dailyFreeLimit?: number | null;
  resetDailyFreeUsed?: boolean;
}) {
  const db = await getMongoDb();
  if (!db) throw new Error("MongoDB unavailable.");
  const $set: Partial<AccessKeyDoc> = {};
  if (typeof input.fullName === "string" && input.fullName.trim().length >= 2) {
    $set.fullName = input.fullName.trim().slice(0, 80);
  }
  if (typeof input.email === "string" && input.email.trim()) {
    const cleanEmail = normalizeEmail(input.email);
    if (!isValidEmail(cleanEmail)) throw new Error("Invalid email format.");
    $set.email = cleanEmail;
    $set.buyerEmail = cleanEmail;
  }
  if (typeof input.label === "string" && input.label.trim()) {
    $set.label = input.label.trim().slice(0, 60);
  }
  if (typeof input.clientId === "string" && input.clientId.trim()) {
    const normalizedId = normalizeClientId(input.clientId);
    const conflict = await db
      .collection<AccessKeyDoc>("access_keys")
      .findOne({ clientId: normalizedId, _id: { $ne: input.keyId } });
    if (conflict) throw new Error(`Client ID "${normalizedId}" already in use.`);
    $set.clientId = normalizedId;
  }
  if (typeof input.active === "boolean") $set.active = input.active;
  if (input.allowedOffers) $set.allowedOffers = sanitizeOffers(input.allowedOffers);
  if (typeof input.maxSessions === "number") {
    $set.maxSessions = Math.max(0, Math.min(25, Math.round(input.maxSessions)));
  }
  if (input.creditsUsd !== undefined) {
    $set.creditsUsd = input.creditsUsd === null ? null : Math.max(0, Math.round(input.creditsUsd * 100) / 100);
  }
  if (typeof input.planTier === "string") $set.planTier = input.planTier;
  if (input.passType !== undefined) $set.passType = input.passType;
  if (input.passExpiresAt !== undefined) $set.passExpiresAt = input.passExpiresAt;
  if (input.passDailyLimit !== undefined) $set.passDailyLimit = input.passDailyLimit;
  if (typeof input.maxQueryLimit === "number") $set.maxQueryLimit = Math.max(100, Math.min(10000, Math.round(input.maxQueryLimit)));
  if (typeof input.maxBatchSize === "number") $set.maxBatchSize = Math.max(1, Math.min(25, Math.round(input.maxBatchSize)));
  if (typeof input.freeApiKeySlots === "number") $set.freeApiKeySlots = Math.max(0, Math.round(input.freeApiKeySlots));
  if (input.dailyFreeLimit !== undefined) {
    $set.dailyFreeLimit =
      input.dailyFreeLimit === null ? null : Math.max(0, Math.min(10000, Math.floor(input.dailyFreeLimit)));
  }
  if (input.resetDailyFreeUsed) {
    $set.dailyFreeUsed = 0;
    $set.dailyFreeDate = getTodayUtcDateKey();
  }

  if (Object.keys($set).length > 0) {
    await db.collection<AccessKeyDoc>("access_keys").updateOne({ _id: input.keyId }, { $set });
  }
  if (input.active === false) {
    await db.collection<SessionDoc>("sessions").deleteMany({ keyId: input.keyId });
  }
}

export async function rotateAccessKeyPasscode(
  keyId: string,
  customPasscode?: string
): Promise<{ passcode: string; codePreview: string }> {
  const db = await getMongoDb();
  if (!db) throw new Error("MongoDB unavailable.");

  const newPass = (customPasscode || "").trim() || generateRandomPasscode("OX");
  if (verifyPasscode(newPass) || verifyControlPasscode(newPass)) {
    throw new Error("Passcode collides with a reserved system password.");
  }

  const codeDigest = digestAccessPasscode(newPass);
  const existing = await db
    .collection<AccessKeyDoc>("access_keys")
    .findOne({ codeDigest, _id: { $ne: keyId } });
  if (existing) {
    throw new Error("Passcode already in use. Choose another.");
  }

  const codePreview = makeCodePreview(newPass);
  await db
    .collection<AccessKeyDoc>("access_keys")
    .updateOne({ _id: keyId }, { $set: { codeDigest, codePreview } });
  return { passcode: newPass, codePreview };
}

export async function deleteAccessKeyRecord(keyId: string) {
  const db = await getMongoDb();
  if (!db) throw new Error("MongoDB unavailable.");
  await Promise.all([
    db.collection<AccessKeyDoc>("access_keys").deleteOne({ _id: keyId }),
    db.collection<SessionDoc>("sessions").deleteMany({ keyId }),
  ]);
}

export async function kickSessionById(sessionId: string) {
  const db = await getMongoDb();
  if (!db) throw new Error("MongoDB unavailable.");
  await db.collection<SessionDoc>("sessions").deleteOne({ _id: sessionId });
}

export async function kickAllKeySessions(keyId: string) {
  const db = await getMongoDb();
  if (!db) throw new Error("MongoDB unavailable.");
  await db.collection<SessionDoc>("sessions").deleteMany({ keyId });
}
