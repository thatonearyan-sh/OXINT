import type { KeyPolicy } from "./api-policy.ts";
import { ApiError } from "./api-http.ts";
import { sealSecret } from "./sealed-secret.ts";
import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import type { AccessKeyDoc } from "./access-control.ts";
import { getSigningSecret, incrementRateBucket, readRateBucket } from "./auth.ts";
import { getMongoDb } from "./mongo.ts";
import {
  ALL_OFFER_IDS,
  API_RATE_LIMIT_WINDOWS,
  type ApiUnlimitedPlanId,
  METERED_API_KEY_FEE_USD,
  sanitizeOffers,
  type OfferId,
} from "./offers.ts";

export type ApiKeyType = "metered" | "unlimited";

export interface ApiKeyDoc extends KeyPolicy {
  webhookUrl?: string | null;
  webhookSecret?: string | null;
  webhookVersion?: string;
  purchasedScopes?: OfferId[];
  spendMonth?: string;
  spendMicros?: number;
  _id: string;
  ownerKeyId: string;
  clientId: string;
  name: string;
  keyDigest: string;
  keyPreview: string;
  keyType: ApiKeyType;
  allowedOffers: OfferId[];
  active: boolean;
  planDurationId?: ApiUnlimitedPlanId | null;
  expiresAt?: Date | null;
  totalRequests: number;
  totalSpentUsd: number;
  lastUsedAt?: Date | null;
  createdAt: Date;
}

export interface ApiKeyPublicInfo extends KeyPolicy {
  editableOffers?: OfferId[];
  webhookUrl?: string | null;
  id: string;
  ownerKeyId: string;
  clientId: string;
  name: string;
  keyPreview: string;
  keyType: ApiKeyType;
  allowedOffers: OfferId[];
  active: boolean;
  planDurationId: ApiUnlimitedPlanId | null;
  expiresAt: string | null;
  totalRequests: number;
  totalSpentUsd: number;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface ApiRateLimitOutcome {
  allowed: boolean;
  retryAfterSec: number;
  failedWindow?: "sec" | "min" | "hour" | "day";
  remainingSec: number;
  remainingMin: number;
  remainingHour: number;
  remainingDay: number;
  headers: Record<string, string>;
}

export function generateApiKeySecret(): string {
  return `ox_live_${crypto.randomBytes(20).toString("hex")}`;
}

export function digestApiKey(rawSecret: string): string {
  const salt = (process.env.KEY_DIGEST_SALT || getSigningSecret()).trim();
  return crypto.createHmac("sha256", salt).update(`apikey:${rawSecret.trim()}`).digest("hex");
}

export function makeApiKeyPreview(rawSecret: string): string {
  const clean = rawSecret.trim();
  if (clean.length <= 14) return "ox_live_••••";
  return `${clean.slice(0, 12)}••••${clean.slice(-4)}`;
}

export function sanitizeApiKeyDoc(doc: ApiKeyDoc): ApiKeyPublicInfo {
  return {
    id: doc._id,
    ...(doc.keyType === "unlimited" ? { editableOffers: doc.purchasedScopes ?? doc.allowedOffers } : {}),
    allowedIps: doc.allowedIps ?? [],
    allowedOrigins: doc.allowedOrigins ?? [],
    monthlySpendLimitUsd: doc.monthlySpendLimitUsd ?? null,
    webhookUrl: doc.webhookUrl ?? null,
    ownerKeyId: doc.ownerKeyId,
    clientId: doc.clientId,
    name: doc.name,
    keyPreview: doc.keyPreview,
    keyType: doc.keyType,
    allowedOffers: sanitizeOffers(doc.allowedOffers),
    active: doc.active,
    planDurationId: doc.planDurationId ?? null,
    expiresAt: doc.expiresAt ? doc.expiresAt.toISOString() : null,
    totalRequests: doc.totalRequests || 0,
    totalSpentUsd: Math.round((doc.totalSpentUsd || 0) * 10000) / 10000,
    lastUsedAt: doc.lastUsedAt ? doc.lastUsedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
  };
}

/** Enforce 4-window API rate limits (3/s, 120/m, 600/h, 4500/24h) across distributed storage. */
export function getCurrentRateRemaining(apiKeyId: string) {
  return apiRateWindows(apiKeyId, readRateBucket);
}

export function enforceApiKeyRateLimits(apiKeyId: string) {
  return apiRateWindows(apiKeyId, incrementRateBucket);
}

async function apiRateWindows(apiKeyId: string, read: typeof incrementRateBucket): Promise<ApiRateLimitOutcome> {
  const [secRes, minRes, hourRes, dayRes] = await Promise.all([
    read(`ak:${apiKeyId}:1s`, API_RATE_LIMIT_WINDOWS.perSecond, 1_000),
    read(`ak:${apiKeyId}:1m`, API_RATE_LIMIT_WINDOWS.perMinute, 60_000),
    read(`ak:${apiKeyId}:1h`, API_RATE_LIMIT_WINDOWS.perHour, 3_600_000),
    read(`ak:${apiKeyId}:24h`, API_RATE_LIMIT_WINDOWS.perDay, 86_400_000),
  ]);

  let failedWindow: ApiRateLimitOutcome["failedWindow"];
  let retryAfterSec = 0;

  if (!secRes.allowed) {
    failedWindow = "sec";
    retryAfterSec = Math.max(retryAfterSec, secRes.retryAfterSec);
  }
  if (!minRes.allowed) {
    failedWindow = failedWindow || "min";
    retryAfterSec = Math.max(retryAfterSec, minRes.retryAfterSec);
  }
  if (!hourRes.allowed) {
    failedWindow = failedWindow || "hour";
    retryAfterSec = Math.max(retryAfterSec, hourRes.retryAfterSec);
  }
  if (!dayRes.allowed) {
    failedWindow = failedWindow || "day";
    retryAfterSec = Math.max(retryAfterSec, dayRes.retryAfterSec);
  }

  const allowed = secRes.allowed && minRes.allowed && hourRes.allowed && dayRes.allowed;
  const headers: Record<string, string> = {
    "X-RateLimit-Limit-Second": String(API_RATE_LIMIT_WINDOWS.perSecond),
    "X-RateLimit-Remaining-Second": String(secRes.remaining),
    "X-RateLimit-Limit-Minute": String(API_RATE_LIMIT_WINDOWS.perMinute),
    "X-RateLimit-Remaining-Minute": String(minRes.remaining),
    "X-RateLimit-Limit-Hour": String(API_RATE_LIMIT_WINDOWS.perHour),
    "X-RateLimit-Remaining-Hour": String(hourRes.remaining),
    "X-RateLimit-Limit-Day": String(API_RATE_LIMIT_WINDOWS.perDay),
    "X-RateLimit-Remaining-Day": String(dayRes.remaining),
  };
  if (!allowed) {
    headers["Retry-After"] = String(Math.max(1, retryAfterSec));
  }

  return {
    allowed,
    retryAfterSec,
    failedWindow,
    remainingSec: secRes.remaining,
    remainingMin: minRes.remaining,
    remainingHour: hourRes.remaining,
    remainingDay: dayRes.remaining,
    headers,
  };
}

/** Mint a metered or unlimited API key; optionally consumes 1 free key slot or $1 account fee. */
export async function mintApiKey(input: {
  ownerKeyId: string;
  clientId: string;
  name: string;
  keyType: ApiKeyType;
  allowedOffers: OfferId[];
  planDurationId?: ApiUnlimitedPlanId | null;
  expiresAt?: Date | null;
  chargeAccountFee?: boolean;
}): Promise<{ apiKey: ApiKeyPublicInfo; secret: string; feePaidUsd: number }> {
  const db = await getMongoDb();
  if (!db) throw new Error("Database unavailable.");

  const offers = sanitizeOffers(input.allowedOffers);
  if (offers.length === 0) {
    throw new Error("Select at least one API service checkbox.");
  }

  let feePaidUsd = 0;
  let consumedFreeSlot = false;

  if (input.chargeAccountFee && input.ownerKeyId !== "root" && input.ownerKeyId !== "global") {
    const ownerCol = db.collection<AccessKeyDoc>("access_keys");
    const slotUsed = await ownerCol.findOneAndUpdate(
      { _id: input.ownerKeyId, active: true, freeApiKeySlots: { $gt: 0 } },
      { $inc: { freeApiKeySlots: -1 } },
      { returnDocument: "after" }
    );
    if (slotUsed) {
      consumedFreeSlot = true;
    } else {
      const ownerDoc = await ownerCol.findOne({ _id: input.ownerKeyId });
      if (!ownerDoc || !ownerDoc.active) throw new Error("Account inactive.");
      if (ownerDoc.creditsUsd !== null) {
        const billed = await ownerCol.findOneAndUpdate(
          {
            _id: input.ownerKeyId,
            active: true,
            creditsUsd: { $ne: null },
            $expr: { $gte: [{ $add: ["$creditsUsd", 1e-6] }, METERED_API_KEY_FEE_USD] },
          },
          [
            {
              $set: {
                creditsUsd: {
                  $max: [0, { $round: [{ $subtract: ["$creditsUsd", METERED_API_KEY_FEE_USD] }, 4] }],
                },
              },
            },
          ],
          { returnDocument: "after" }
        );
        if (!billed) {
          throw new Error(
            `Creating a metered API key costs $${METERED_API_KEY_FEE_USD.toFixed(2)}. Add funds at Checkout first.`
          );
        }
        feePaidUsd = METERED_API_KEY_FEE_USD;
      }
    }
  }

  const secret = generateApiKeySecret();
  const doc: ApiKeyDoc = {
    _id: `ak_${crypto.randomBytes(6).toString("hex")}`,
    ownerKeyId: input.ownerKeyId,
    clientId: input.clientId,
    name: input.name.trim().slice(0, 60) || "OXINT API Key",
    keyDigest: digestApiKey(secret),
    keyPreview: makeApiKeyPreview(secret),
    keyType: input.keyType,
    allowedOffers: offers.length > 0 ? offers : [...ALL_OFFER_IDS],
    active: true,
    ...(input.keyType === "unlimited" ? { purchasedScopes: offers } : {}),
    planDurationId: input.planDurationId ?? null,
    expiresAt: input.expiresAt ?? null,
    totalRequests: 0,
    totalSpentUsd: 0,
    lastUsedAt: null,
    createdAt: new Date(),
  };

  try {
    await db.collection<ApiKeyDoc>("api_keys").insertOne(doc);
  } catch (err) {
    // Rollback slot/fee on unexpected insert error
    if (consumedFreeSlot) {
      await db.collection<AccessKeyDoc>("access_keys").updateOne({ _id: input.ownerKeyId }, { $inc: { freeApiKeySlots: 1 } });
    } else if (feePaidUsd > 0) {
      await db.collection<AccessKeyDoc>("access_keys").updateOne({ _id: input.ownerKeyId }, { $inc: { creditsUsd: feePaidUsd } });
    }
    throw err;
  }

  return { apiKey: sanitizeApiKeyDoc(doc), secret, feePaidUsd };
}

export async function listApiKeysForOwner(ownerKeyId?: string): Promise<ApiKeyPublicInfo[]> {
  const db = await getMongoDb();
  if (!db) throw new ApiError(503, "SERVICE_UNAVAILABLE", "Could not load API keys.");
  const filter = ownerKeyId ? { ownerKeyId } : {};
  const docs = await db.collection<ApiKeyDoc>("api_keys").find(filter).sort({ createdAt: -1 }).limit(200).toArray();
  return docs.map(sanitizeApiKeyDoc);
}

export async function authenticateDeveloperApiKey(req: NextRequest): Promise<
  | {
      ok: true;
      apiKey: ApiKeyDoc;
      ownerDoc: AccessKeyDoc | null;
    }
  | { ok: false; status: number; code: string; error: string; apiKey?: ApiKeyDoc }
> {
  const authHeader = req.headers.get("authorization") || "";
  const headerKey = req.headers.get("x-api-key") || "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  const rawKey = (headerKey || bearer).trim();

  if (!rawKey || !rawKey.startsWith("ox_live_")) {
    return {
      ok: false,
      status: 401,
      code: "MISSING_API_KEY",
      error: "Provide a valid API key via Authorization: Bearer ox_live_... or x-api-key header.",
    };
  }

  const db = await getMongoDb();
  if (!db) {
    return { ok: false, status: 503, code: "SERVICE_UNAVAILABLE", error: "OXINT API is temporarily unavailable." };
  }

  const doc = await db.collection<ApiKeyDoc>("api_keys").findOne({ keyDigest: digestApiKey(rawKey) });
  if (!doc || !doc.active) {
    return { ok: false, status: 401, code: "INVALID_API_KEY", error: "Invalid or revoked API key." };
  }
  if (doc.expiresAt && doc.expiresAt.getTime() <= Date.now()) {
    return { ok: false, status: 401, code: "API_KEY_EXPIRED", error: "Unlimited API key has expired." };
  }

  let ownerDoc: AccessKeyDoc | null = null;
  if (doc.ownerKeyId !== "root" && doc.ownerKeyId !== "global") {
    ownerDoc = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: doc.ownerKeyId });
    if (!ownerDoc || !ownerDoc.active || (ownerDoc.expiresAt && ownerDoc.expiresAt.getTime() <= Date.now())) {
      return {
        ok: false,
        status: 403,
        code: "ACCOUNT_SUSPENDED",
        apiKey: doc,
        error: "Parent account is inactive or suspended.",
      };
    }
  }

  return { ok: true, apiKey: doc, ownerDoc };
}

export async function updateApiKeyRecord(input: {
  apiKeyId: string;
  ownerKeyId?: string;
  name?: string;
  active?: boolean;
  allowedOffers?: OfferId[];
  expiresAt?: Date | null;
  rotateSecret?: boolean;
  policy?: KeyPolicy;
  webhookUrl?: string | null;
  rotateWebhookSecret?: boolean;
}): Promise<{ apiKey: ApiKeyPublicInfo; rotatedSecret?: string; webhookSigningSecret?: string }> {
  const db = await getMongoDb();
  if (!db) throw new Error("Database unavailable.");

  const filter: Record<string, unknown> = { _id: input.apiKeyId };
  if (input.ownerKeyId) filter.ownerKeyId = input.ownerKeyId;

  const current = await db.collection<ApiKeyDoc>("api_keys").findOne(filter);
  if (!current) throw new ApiError(404, "KEY_NOT_FOUND", "API key not found.");
  const $set: Partial<ApiKeyDoc> = { ...input.policy };
  let webhookSigningSecret: string | undefined;
  if (input.webhookUrl !== undefined || input.rotateWebhookSecret) {
    const url = input.webhookUrl === undefined ? current.webhookUrl : input.webhookUrl;
    if (input.rotateWebhookSecret && !url) throw new ApiError(400, "BAD_REQUEST", "Configure a webhook URL first.");
    if (url !== current.webhookUrl || input.rotateWebhookSecret) {
      filter.webhookVersion = current.webhookVersion ?? { $exists: false };
      $set.webhookUrl = url ?? null;
      $set.webhookVersion = crypto.randomUUID();
      webhookSigningSecret = url ? crypto.randomBytes(32).toString("base64url") : undefined;
      $set.webhookSecret = webhookSigningSecret ? sealSecret(webhookSigningSecret, "webhook:" + current._id) : null;
    }
  }
  if (typeof input.name === "string" && input.name.trim()) {
    $set.name = input.name.trim().slice(0, 60);
  }
  if (typeof input.active === "boolean") $set.active = input.active;
  if (input.allowedOffers) {
    const clean = sanitizeOffers(input.allowedOffers);
    if (clean.length === 0) throw new Error("At least one offer must remain enabled.");
    if (current.keyType === "unlimited") {
      const ceiling = current.purchasedScopes ?? current.allowedOffers;
      if (clean.some(id => !ceiling.includes(id))) throw new ApiError(403, "FORBIDDEN_API_SCOPE", "A selected service is outside this subscription.");
      $set.purchasedScopes = ceiling;
    }
    $set.allowedOffers = clean;
  }
  if (input.expiresAt !== undefined) $set.expiresAt = input.expiresAt;

  let rotatedSecret: string | undefined;
  if (input.rotateSecret) {
    rotatedSecret = generateApiKeySecret();
    $set.keyDigest = digestApiKey(rotatedSecret);
    $set.keyPreview = makeApiKeyPreview(rotatedSecret);
  }

  const updated = await db
    .collection<ApiKeyDoc>("api_keys")
    .findOneAndUpdate(filter, { $set }, { returnDocument: "after" });
  if (!updated) throw new ApiError(409, "KEY_CHANGED", "Key settings changed. Refresh and try again.");
  return { apiKey: sanitizeApiKeyDoc(updated), ...(rotatedSecret ? { rotatedSecret } : {}), ...(webhookSigningSecret ? { webhookSigningSecret } : {}) };
}

export async function deleteApiKeyRecord(apiKeyId: string, ownerKeyId?: string): Promise<boolean> {
  const db = await getMongoDb();
  if (!db) throw new Error("Database unavailable.");
  const filter: Record<string, unknown> = { _id: apiKeyId };
  if (ownerKeyId) filter.ownerKeyId = ownerKeyId;
  const res = await db.collection<ApiKeyDoc>("api_keys").deleteOne(filter);
  return res.deletedCount > 0;
}

export async function recordApiKeyUsage(apiKeyId: string, spentUsd: number): Promise<void> {
  const db = await getMongoDb();
  if (!db) return;
  await db
    .collection<ApiKeyDoc>("api_keys")
    .updateOne(
      { _id: apiKeyId },
      { $inc: { totalRequests: 1, totalSpentUsd: Math.max(0, spentUsd) }, $set: { lastUsedAt: new Date() } }
    )
    .catch(() => undefined);
}
