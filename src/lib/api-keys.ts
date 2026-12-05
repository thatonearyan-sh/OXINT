import crypto from "node:crypto";
import type { ClientSession, Db } from "mongodb";
import type { NextRequest } from "next/server";
import type { AccessKeyDoc } from "./access-control.ts";
import { getSigningSecret, incrementRateBucket, readRateBucket } from "./auth.ts";
import { ApiError } from "./api-http.ts";
import type {
  ComposableKeyRules,
  KeyPolicy,
  KeyRateLimits,
  KeyStatusValue,
  KeyWalletMode,
} from "./api-policy.ts";
import { getMongoDb } from "./mongo.ts";
import {
  ALL_OFFER_IDS,
  API_RATE_LIMIT_WINDOWS,
  type ApiUnlimitedPlanId,
  METERED_API_KEY_FEE_USD,
  sanitizeOffers,
  type OfferId,
} from "./offers.ts";
import { sealSecret } from "./sealed-secret.ts";
import type { UpstreamChannelPolicy } from "./upstream-health.ts";

export type ApiKeyType = "metered" | "unlimited";
export type { KeyRateLimits, KeyStatusValue, KeyWalletMode };

export type KeyRuntimeStatus =
  | "active"
  | "scheduled"
  | "paused"
  | "suspended"
  | "revoked"
  | "expired"
  | "depleted"
  | "spend_limit_reached"
  | "quota_exhausted";

export interface ApiKeyDoc extends KeyPolicy, ComposableKeyRules {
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
  status?: KeyStatusValue;
  statusReason?: string | null;
  startsAt?: Date | null;
  slidingDurationDays?: number | null;
  firstUsedAt?: Date | null;
  pausedAt?: Date | null;
  suspendedAt?: Date | null;
  revokedAt?: Date | null;
  walletMode?: KeyWalletMode;
  creditBalanceUsd?: number | null;
  lifetimeSpendLimitUsd?: number | null;
  dailyRequestLimit?: number | null;
  maxTotalRequests?: number | null;
  maxQueryLimit?: number | null;
  maxBatchSize?: number | null;
  priceMultiplier?: number;
  allowCacheBypass?: boolean;
  sandboxMode?: boolean;
  upstreamChannel?: UpstreamChannelPolicy;
  customRateLimits?: KeyRateLimits | null;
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
  walletMode: KeyWalletMode;
  billingMode: "prepaid" | "unlimited" | "account_wallet";
  creditBalanceUsd: number | null;
  lifetimeSpendLimitUsd: number | null;
  monthlySpentUsd: number;
  dailyRequestLimit: number | null;
  maxTotalRequests: number | null;
  maxQueryLimit: number | null;
  maxBatchSize: number | null;
  priceMultiplier: number;
  allowCacheBypass: boolean;
  sandboxMode: boolean;
  upstreamChannel: UpstreamChannelPolicy;
  customRateLimits: KeyRateLimits | null;
  effectiveRateLimits: { perSecond: number; perMinute: number; perHour: number; perDay: number };
  status: KeyStatusValue;
  runtimeStatus: KeyRuntimeStatus;
  statusReason: string | null;
  startsAt: string | null;
  slidingDurationDays: number | null;
  firstUsedAt: string | null;
  allowedOffers: OfferId[];
  active: boolean;
  planDurationId: ApiUnlimitedPlanId | null;
  expiresAt: string | null;
  totalRequests: number;
  totalSpentUsd: number;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface BuyerSafeKeyInfo {
  name: string;
  keyPreview: string;
  keyType: ApiKeyType;
  billingMode: "prepaid" | "unlimited" | "account_wallet";
  status: KeyRuntimeStatus;
  statusReason: string | null;
  active: boolean;
  allowedOffers: OfferId[];
  startsAt: string | null;
  expiresAt: string | null;
  slidingDurationDays: number | null;
  firstUsedAt: string | null;
  maxQueryLimit: number;
  maxBatchSize: number;
  allowCacheBypass: boolean;
  sandboxMode: boolean;
  allowedIps: string[];
  allowedOrigins: string[];
  monthlySpendLimitUsd: number | null;
  monthlySpentUsd: number;
  lifetimeSpendLimitUsd: number | null;
  dailyRequestLimit: number | null;
  maxTotalRequests: number | null;
  webhookConfigured: boolean;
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

export function resolveWalletMode(doc: Pick<ApiKeyDoc, "walletMode" | "keyType" | "ownerKeyId" | "creditBalanceUsd">): KeyWalletMode {
  if (doc.walletMode === "standalone" || doc.walletMode === "owner" || doc.walletMode === "unlimited") return doc.walletMode;
  if (doc.keyType === "unlimited") return "unlimited";
  if (typeof doc.creditBalanceUsd === "number") return "standalone";
  if (doc.ownerKeyId === "root" || doc.ownerKeyId === "global") return "unlimited";
  return "owner";
}

export function billingModeOf(walletMode: KeyWalletMode): "prepaid" | "unlimited" | "account_wallet" {
  if (walletMode === "standalone") return "prepaid";
  if (walletMode === "unlimited") return "unlimited";
  return "account_wallet";
}

export function effectiveRateWindows(doc?: Pick<ApiKeyDoc, "customRateLimits" | "dailyRequestLimit"> | null) {
  const custom = doc?.customRateLimits;
  const baseDay = custom?.perDay ?? API_RATE_LIMIT_WINDOWS.perDay;
  return {
    perSecond: custom?.perSecond ?? API_RATE_LIMIT_WINDOWS.perSecond,
    perMinute: custom?.perMinute ?? API_RATE_LIMIT_WINDOWS.perMinute,
    perHour: custom?.perHour ?? API_RATE_LIMIT_WINDOWS.perHour,
    perDay: doc?.dailyRequestLimit != null ? Math.min(baseDay, doc.dailyRequestLimit) : baseDay,
  };
}

export function resolveKeyBalanceUsd(key: ApiKeyDoc, ownerDoc: AccessKeyDoc | null): number | null {
  const walletMode = resolveWalletMode(key);
  if (walletMode === "unlimited") return null;
  if (walletMode === "standalone") return Math.max(0, Math.round((key.creditBalanceUsd ?? 0) * 1e6) / 1e6);
  return ownerDoc ? ownerDoc.creditsUsd : null;
}

export function resolveKeyRuntimeState(
  key: ApiKeyDoc,
  ownerDoc: AccessKeyDoc | null,
  now = new Date()
): {
  status: KeyRuntimeStatus;
  errorStatus: number;
  errorCode: string;
  errorMessage: string;
  balanceUsd: number | null;
  monthlySpentUsd: number;
  monthlyRemainingUsd: number | null;
  lifetimeRemainingUsd: number | null;
  requestsRemaining: number | null;
  billingMode: "prepaid" | "unlimited" | "account_wallet";
} {
  const walletMode = resolveWalletMode(key);
  const billingMode = billingModeOf(walletMode);
  const balanceUsd = resolveKeyBalanceUsd(key, ownerDoc);
  const month = now.toISOString().slice(0, 7);
  const monthlySpentUsd = key.spendMonth === month ? Math.round(((key.spendMicros ?? 0) / 1e6) * 1e6) / 1e6 : 0;
  const monthlyRemainingUsd =
    key.monthlySpendLimitUsd != null ? Math.max(0, Math.round((key.monthlySpendLimitUsd - monthlySpentUsd) * 1e6) / 1e6) : null;
  const lifetimeRemainingUsd =
    key.lifetimeSpendLimitUsd != null ? Math.max(0, Math.round((key.lifetimeSpendLimitUsd - (key.totalSpentUsd || 0)) * 1e6) / 1e6) : null;
  const requestsRemaining =
    key.maxTotalRequests != null ? Math.max(0, key.maxTotalRequests - (key.totalRequests || 0)) : null;

  const explicitStatus: KeyStatusValue = key.status || (key.active ? "active" : "paused");
  const base = { balanceUsd, monthlySpentUsd, monthlyRemainingUsd, lifetimeRemainingUsd, requestsRemaining, billingMode };

  if (explicitStatus === "revoked") {
    return { ...base, status: "revoked", errorStatus: 401, errorCode: "KEY_REVOKED", errorMessage: "API key has been permanently revoked." };
  }
  if (explicitStatus === "suspended" || (walletMode === "owner" && (!ownerDoc || !ownerDoc.active))) {
    return {
      ...base,
      status: "suspended",
      errorStatus: 403,
      errorCode: "KEY_SUSPENDED",
      errorMessage: key.statusReason ? `API key is suspended: ${key.statusReason}` : "API key is currently suspended.",
    };
  }
  if (explicitStatus === "paused" || !key.active) {
    return {
      ...base,
      status: "paused",
      errorStatus: 403,
      errorCode: "KEY_PAUSED",
      errorMessage: key.statusReason ? `API key is paused: ${key.statusReason}` : "API key is currently paused by its administrator.",
    };
  }
  if (key.startsAt && key.startsAt.getTime() > now.getTime()) {
    return {
      ...base,
      status: "scheduled",
      errorStatus: 403,
      errorCode: "KEY_NOT_YET_ACTIVE",
      errorMessage: `API key activates at ${key.startsAt.toISOString()}.`,
    };
  }
  if (
    (key.expiresAt && key.expiresAt.getTime() <= now.getTime()) ||
    (walletMode === "owner" && ownerDoc?.expiresAt && ownerDoc.expiresAt.getTime() <= now.getTime())
  ) {
    return { ...base, status: "expired", errorStatus: 401, errorCode: "API_KEY_EXPIRED", errorMessage: "API key has expired." };
  }
  if (balanceUsd !== null && balanceUsd <= 0) {
    return {
      ...base,
      status: "depleted",
      errorStatus: 402,
      errorCode: "INSUFFICIENT_CREDITS",
      errorMessage: "API key credit balance is $0.00. Top up to continue making requests.",
    };
  }
  if ((monthlyRemainingUsd !== null && monthlyRemainingUsd <= 0) || (lifetimeRemainingUsd !== null && lifetimeRemainingUsd <= 0)) {
    return {
      ...base,
      status: "spend_limit_reached",
      errorStatus: 402,
      errorCode: monthlyRemainingUsd !== null && monthlyRemainingUsd <= 0 ? "MONTHLY_SPEND_LIMIT" : "LIFETIME_SPEND_LIMIT",
      errorMessage: "Configured USD spend limit has been reached for this key.",
    };
  }
  if (requestsRemaining !== null && requestsRemaining <= 0) {
    return {
      ...base,
      status: "quota_exhausted",
      errorStatus: 429,
      errorCode: "QUOTA_EXHAUSTED",
      errorMessage: "Maximum total request allocation for this key has been reached.",
    };
  }
  return { ...base, status: "active", errorStatus: 200, errorCode: "OK", errorMessage: "" };
}

export function sanitizeApiKeyDoc(doc: ApiKeyDoc, ownerDoc: AccessKeyDoc | null = null): ApiKeyPublicInfo {
  const walletMode = resolveWalletMode(doc);
  const runtime = resolveKeyRuntimeState(doc, ownerDoc);
  const explicitStatus: KeyStatusValue = doc.status || (doc.active ? "active" : "paused");
  return {
    id: doc._id,
    ...(doc.keyType === "unlimited" ? { editableOffers: doc.purchasedScopes ?? doc.allowedOffers } : {}),
    allowedIps: doc.allowedIps ?? [],
    allowedOrigins: doc.allowedOrigins ?? [],
    monthlySpendLimitUsd: doc.monthlySpendLimitUsd ?? null,
    monthlySpentUsd: runtime.monthlySpentUsd,
    lifetimeSpendLimitUsd: doc.lifetimeSpendLimitUsd ?? null,
    dailyRequestLimit: doc.dailyRequestLimit ?? null,
    maxTotalRequests: doc.maxTotalRequests ?? null,
    maxQueryLimit: doc.maxQueryLimit ?? null,
    maxBatchSize: doc.maxBatchSize ?? null,
    priceMultiplier: doc.priceMultiplier ?? 1,
    allowCacheBypass: doc.allowCacheBypass ?? true,
    sandboxMode: doc.sandboxMode ?? false,
    upstreamChannel: doc.upstreamChannel ?? "auto",
    customRateLimits: doc.customRateLimits ?? null,
    effectiveRateLimits: effectiveRateWindows(doc),
    walletMode,
    billingMode: runtime.billingMode,
    creditBalanceUsd: doc.creditBalanceUsd ?? null,
    status: explicitStatus,
    runtimeStatus: runtime.status,
    statusReason: doc.statusReason ?? null,
    startsAt: doc.startsAt ? doc.startsAt.toISOString() : null,
    slidingDurationDays: doc.slidingDurationDays ?? null,
    firstUsedAt: doc.firstUsedAt ? doc.firstUsedAt.toISOString() : null,
    webhookUrl: doc.webhookUrl ?? null,
    ownerKeyId: doc.ownerKeyId,
    clientId: doc.clientId,
    name: doc.name,
    keyPreview: doc.keyPreview,
    keyType: doc.keyType,
    allowedOffers: sanitizeOffers(doc.allowedOffers),
    active: explicitStatus === "active" && doc.active,
    planDurationId: doc.planDurationId ?? null,
    expiresAt: doc.expiresAt ? doc.expiresAt.toISOString() : null,
    totalRequests: doc.totalRequests || 0,
    totalSpentUsd: Math.round((doc.totalSpentUsd || 0) * 1_000_000) / 1_000_000,
    lastUsedAt: doc.lastUsedAt ? doc.lastUsedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function sanitizeBuyerApiKey(doc: ApiKeyDoc, ownerDoc: AccessKeyDoc | null = null): BuyerSafeKeyInfo {
  const runtime = resolveKeyRuntimeState(doc, ownerDoc);
  return {
    name: doc.name,
    keyPreview: doc.keyPreview,
    keyType: doc.keyType,
    billingMode: runtime.billingMode,
    status: runtime.status,
    statusReason: doc.statusReason ?? null,
    active: runtime.status === "active",
    allowedOffers: sanitizeOffers(doc.allowedOffers),
    startsAt: doc.startsAt ? doc.startsAt.toISOString() : null,
    expiresAt: doc.expiresAt ? doc.expiresAt.toISOString() : null,
    slidingDurationDays: doc.slidingDurationDays ?? null,
    firstUsedAt: doc.firstUsedAt ? doc.firstUsedAt.toISOString() : null,
    maxQueryLimit: doc.maxQueryLimit ?? 10000,
    maxBatchSize: doc.maxBatchSize ?? 25,
    allowCacheBypass: doc.allowCacheBypass ?? true,
    sandboxMode: doc.sandboxMode ?? false,
    allowedIps: doc.allowedIps ?? [],
    allowedOrigins: doc.allowedOrigins ?? [],
    monthlySpendLimitUsd: doc.monthlySpendLimitUsd ?? null,
    monthlySpentUsd: runtime.monthlySpentUsd,
    lifetimeSpendLimitUsd: doc.lifetimeSpendLimitUsd ?? null,
    dailyRequestLimit: doc.dailyRequestLimit ?? null,
    maxTotalRequests: doc.maxTotalRequests ?? null,
    webhookConfigured: Boolean(doc.webhookUrl),
    totalRequests: doc.totalRequests || 0,
    totalSpentUsd: Math.round((doc.totalSpentUsd || 0) * 1_000_000) / 1_000_000,
    lastUsedAt: doc.lastUsedAt ? doc.lastUsedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
  };
}

/** Enforce 4-window API rate limits across distributed storage using per-key windows. */
export function getCurrentRateRemaining(
  apiKeyId: string,
  limits?: Pick<ApiKeyDoc, "customRateLimits" | "dailyRequestLimit"> | null
) {
  return apiRateWindows(apiKeyId, readRateBucket, effectiveRateWindows(limits));
}

export function enforceApiKeyRateLimits(
  apiKeyId: string,
  limits?: Pick<ApiKeyDoc, "customRateLimits" | "dailyRequestLimit"> | null
) {
  return apiRateWindows(apiKeyId, incrementRateBucket, effectiveRateWindows(limits));
}

export function enforceReadRateLimits(apiKeyId: string) {
  return apiRateWindows(`read:${apiKeyId}`, incrementRateBucket, {
    perSecond: 15,
    perMinute: 600,
    perHour: 5000,
    perDay: 50000,
  });
}

async function apiRateWindows(
  bucketKey: string,
  read: typeof incrementRateBucket,
  windows: { perSecond: number; perMinute: number; perHour: number; perDay: number } = API_RATE_LIMIT_WINDOWS
): Promise<ApiRateLimitOutcome> {
  const [secRes, minRes, hourRes, dayRes] = await Promise.all([
    read(`ak:${bucketKey}:1s`, windows.perSecond, 1_000),
    read(`ak:${bucketKey}:1m`, windows.perMinute, 60_000),
    read(`ak:${bucketKey}:1h`, windows.perHour, 3_600_000),
    read(`ak:${bucketKey}:24h`, windows.perDay, 86_400_000),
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
    "X-RateLimit-Limit-Second": String(windows.perSecond),
    "X-RateLimit-Remaining-Second": String(secRes.remaining),
    "X-RateLimit-Limit-Minute": String(windows.perMinute),
    "X-RateLimit-Remaining-Minute": String(minRes.remaining),
    "X-RateLimit-Limit-Hour": String(windows.perHour),
    "X-RateLimit-Remaining-Hour": String(hourRes.remaining),
    "X-RateLimit-Limit-Day": String(windows.perDay),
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

/** Mint a composable or standard API key; optionally consumes 1 free key slot or $1 account fee. */
export async function mintApiKey(input: {
  ownerKeyId: string;
  clientId: string;
  name: string;
  keyType: ApiKeyType;
  allowedOffers: OfferId[];
  planDurationId?: ApiUnlimitedPlanId | null;
  expiresAt?: Date | null;
  chargeAccountFee?: boolean;
  policy?: KeyPolicy;
  rules?: ComposableKeyRules;
  webhookUrl?: string | null;
  tx?: { db: Db; session: ClientSession };
}): Promise<{ apiKey: ApiKeyPublicInfo; secret: string; feePaidUsd: number; webhookSigningSecret?: string }> {
  const db = input.tx?.db ?? await getMongoDb();
  if (!db) throw new Error("Database unavailable.");
  if (input.tx && input.chargeAccountFee) throw new Error("Transactional key mint cannot charge a fee.");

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
  const id = `ak_${crypto.randomBytes(6).toString("hex")}`;
  const r = input.rules ?? {};
  const walletMode: KeyWalletMode =
    r.walletMode ??
    (input.keyType === "unlimited"
      ? "unlimited"
      : input.ownerKeyId === "root" || input.ownerKeyId === "global"
      ? "standalone"
      : "owner");
  const effectiveKeyType: ApiKeyType = walletMode === "unlimited" ? "unlimited" : "metered";
  const initialStatus: KeyStatusValue = r.status ?? "active";
  let webhookSigningSecret: string | undefined;
  let sealedWebhookSecret: string | null = null;
  let webhookVersion: string | undefined;
  if (input.webhookUrl) {
    webhookVersion = crypto.randomUUID();
    webhookSigningSecret = crypto.randomBytes(32).toString("base64url");
    sealedWebhookSecret = sealSecret(webhookSigningSecret, "webhook:" + id);
  }
  const doc: ApiKeyDoc = {
    _id: id,
    ownerKeyId: walletMode === "standalone" ? "standalone" : input.ownerKeyId,
    clientId: walletMode === "standalone" ? "KEY" : input.clientId,
    name: input.name.trim().slice(0, 60) || "OXINT API Key",
    keyDigest: digestApiKey(secret),
    keyPreview: makeApiKeyPreview(secret),
    keyType: effectiveKeyType,
    walletMode,
    creditBalanceUsd: walletMode === "standalone" ? Math.max(0, r.creditBalanceUsd ?? 0) : null,
    allowedOffers: offers.length > 0 ? offers : [...ALL_OFFER_IDS],
    active: initialStatus === "active",
    status: initialStatus,
    statusReason: r.statusReason ?? null,
    startsAt: r.startsAt ?? null,
    slidingDurationDays: r.slidingDurationDays ?? null,
    firstUsedAt: null,
    ...(initialStatus === "paused" ? { pausedAt: new Date() } : {}),
    ...(initialStatus === "suspended" ? { suspendedAt: new Date() } : {}),
    ...(effectiveKeyType === "unlimited" ? { purchasedScopes: offers } : {}),
    ...(input.policy ?? {}),
    ...(r.lifetimeSpendLimitUsd !== undefined ? { lifetimeSpendLimitUsd: r.lifetimeSpendLimitUsd } : {}),
    ...(r.dailyRequestLimit !== undefined ? { dailyRequestLimit: r.dailyRequestLimit } : {}),
    ...(r.maxTotalRequests !== undefined ? { maxTotalRequests: r.maxTotalRequests } : {}),
    ...(r.maxQueryLimit !== undefined ? { maxQueryLimit: r.maxQueryLimit } : {}),
    ...(r.maxBatchSize !== undefined ? { maxBatchSize: r.maxBatchSize } : {}),
    priceMultiplier: r.priceMultiplier ?? 1,
    allowCacheBypass: r.allowCacheBypass ?? true,
    sandboxMode: r.sandboxMode ?? false,
    upstreamChannel: r.upstreamChannel ?? "auto",
    ...(r.customRateLimits !== undefined ? { customRateLimits: r.customRateLimits } : {}),
    ...(input.webhookUrl ? { webhookUrl: input.webhookUrl, webhookSecret: sealedWebhookSecret, webhookVersion } : {}),
    planDurationId: input.planDurationId ?? null,
    expiresAt: r.slidingDurationDays ? null : (input.expiresAt ?? null),
    totalRequests: 0,
    totalSpentUsd: 0,
    lastUsedAt: null,
    createdAt: new Date(),
  };

  try {
    await db.collection<ApiKeyDoc>("api_keys").insertOne(doc, { session: input.tx?.session });
  } catch (err) {
    // Rollback slot/fee on unexpected insert error
    if (consumedFreeSlot) {
      await db.collection<AccessKeyDoc>("access_keys").updateOne({ _id: input.ownerKeyId }, { $inc: { freeApiKeySlots: 1 } });
    } else if (feePaidUsd > 0) {
      await db.collection<AccessKeyDoc>("access_keys").updateOne({ _id: input.ownerKeyId }, { $inc: { creditsUsd: feePaidUsd } });
    }
    throw err;
  }

  return {
    apiKey: sanitizeApiKeyDoc(doc),
    secret,
    feePaidUsd,
    ...(webhookSigningSecret ? { webhookSigningSecret } : {}),
  };
}

export async function listApiKeysForOwner(ownerKeyId?: string): Promise<ApiKeyPublicInfo[]> {
  const db = await getMongoDb();
  if (!db) throw new ApiError(503, "SERVICE_UNAVAILABLE", "Could not load API keys.");
  const filter = ownerKeyId ? { ownerKeyId } : {};
  const docs = await db.collection<ApiKeyDoc>("api_keys").find(filter).sort({ createdAt: -1 }).limit(200).toArray();
  const ownerIds = [...new Set(docs.map((d) => d.ownerKeyId).filter((id) => id && id !== "root" && id !== "global" && id !== "standalone"))];
  const owners = ownerIds.length
    ? await db.collection<AccessKeyDoc>("access_keys").find({ _id: { $in: ownerIds } }).toArray()
    : [];
  const ownerMap = new Map(owners.map((o) => [o._id, o]));
  return docs.map((d) => sanitizeApiKeyDoc(d, ownerMap.get(d.ownerKeyId) ?? null));
}

export async function reserveStandaloneKeyCredits(
  apiKeyId: string,
  amountUsd: number,
  tx: { db: Db; session: ClientSession }
): Promise<{ reserved: boolean; remainingCreditsUsd: number }> {
  if (amountUsd <= 0) {
    const doc = await tx.db.collection<ApiKeyDoc>("api_keys").findOne({ _id: apiKeyId }, { session: tx.session });
    return { reserved: true, remainingCreditsUsd: doc?.creditBalanceUsd ?? 0 };
  }
  const updated = await tx.db.collection<ApiKeyDoc>("api_keys").findOneAndUpdate(
    {
      _id: apiKeyId,
      walletMode: "standalone",
      active: true,
      creditBalanceUsd: { $ne: null },
      $expr: { $gte: [{ $round: ["$creditBalanceUsd", 6] }, amountUsd] },
    },
    [{ $set: { creditBalanceUsd: { $max: [0, { $round: [{ $subtract: ["$creditBalanceUsd", amountUsd] }, 6] }] } } }],
    { returnDocument: "after", session: tx.session }
  );
  if (!updated) {
    const existing = await tx.db.collection<ApiKeyDoc>("api_keys").findOne({ _id: apiKeyId }, { session: tx.session });
    return { reserved: false, remainingCreditsUsd: existing?.creditBalanceUsd ?? 0 };
  }
  return { reserved: true, remainingCreditsUsd: updated.creditBalanceUsd ?? 0 };
}

export async function refundStandaloneKeyCredits(
  apiKeyId: string,
  amountUsd: number,
  tx: { db: Db; session: ClientSession }
): Promise<number | null> {
  if (amountUsd <= 0) return null;
  const updated = await tx.db.collection<ApiKeyDoc>("api_keys").findOneAndUpdate(
    { _id: apiKeyId, walletMode: "standalone", creditBalanceUsd: { $ne: null } },
    [{ $set: { creditBalanceUsd: { $round: [{ $add: ["$creditBalanceUsd", amountUsd] }, 6] } } }],
    { returnDocument: "after", session: tx.session }
  );
  return typeof updated?.creditBalanceUsd === "number" ? updated.creditBalanceUsd : null;
}

export async function authenticateDeveloperApiKey(req: NextRequest): Promise<
  | {
      ok: true;
      apiKey: ApiKeyDoc;
      ownerDoc: AccessKeyDoc | null;
      runtime: ReturnType<typeof resolveKeyRuntimeState>;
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
  if (!doc) {
    return { ok: false, status: 401, code: "INVALID_API_KEY", error: "API key not found or invalid." };
  }
  if (doc.status === "revoked") {
    return { ok: false, status: 401, code: "KEY_REVOKED", apiKey: doc, error: "API key has been permanently revoked." };
  }

  let ownerDoc: AccessKeyDoc | null = null;
  const walletMode = resolveWalletMode(doc);
  if (walletMode === "owner" && doc.ownerKeyId !== "root" && doc.ownerKeyId !== "global" && doc.ownerKeyId !== "standalone") {
    ownerDoc = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: doc.ownerKeyId });
    if (!ownerDoc) {
      return {
        ok: false,
        status: 403,
        code: "KEY_SUSPENDED",
        apiKey: doc,
        error: "API key is currently suspended.",
      };
    }
  }

  const runtime = resolveKeyRuntimeState(doc, ownerDoc);
  return { ok: true, apiKey: doc, ownerDoc, runtime };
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
  rules?: ComposableKeyRules;
  targetOwnerKeyId?: string;
  targetClientId?: string;
  webhookUrl?: string | null;
  rotateWebhookSecret?: boolean;
}): Promise<{ apiKey: ApiKeyPublicInfo; rotatedSecret?: string; webhookSigningSecret?: string }> {
  const db = await getMongoDb();
  if (!db) throw new Error("Database unavailable.");

  const filter: Record<string, unknown> = { _id: input.apiKeyId };
  if (input.ownerKeyId) filter.ownerKeyId = input.ownerKeyId;

  const current = await db.collection<ApiKeyDoc>("api_keys").findOne(filter);
  if (!current) throw new ApiError(404, "KEY_NOT_FOUND", "API key not found.");
  const r = input.rules ?? {};
  const $set: Partial<ApiKeyDoc> = { ...input.policy };
  if (r.walletMode !== undefined) {
    $set.walletMode = r.walletMode;
    $set.keyType = r.walletMode === "unlimited" ? "unlimited" : "metered";
    if (r.walletMode === "standalone") {
      $set.ownerKeyId = "standalone";
      $set.clientId = "KEY";
      if (r.creditBalanceUsd === undefined && current.creditBalanceUsd == null) $set.creditBalanceUsd = 0;
    } else if (r.walletMode === "owner" && input.targetOwnerKeyId) {
      $set.ownerKeyId = input.targetOwnerKeyId;
      $set.clientId = input.targetClientId || "KEY";
      $set.creditBalanceUsd = null;
    } else if (r.walletMode === "unlimited") {
      $set.creditBalanceUsd = null;
    }
  }
  if (r.creditBalanceUsd !== undefined) {
    $set.creditBalanceUsd = r.creditBalanceUsd;
  } else if (typeof r.adjustCreditsUsd === "number" && r.adjustCreditsUsd !== 0) {
    const base = current.creditBalanceUsd ?? 0;
    $set.creditBalanceUsd = Math.max(0, Math.round((base + r.adjustCreditsUsd) * 1e6) / 1e6);
  }
  if (r.lifetimeSpendLimitUsd !== undefined) $set.lifetimeSpendLimitUsd = r.lifetimeSpendLimitUsd;
  if (r.dailyRequestLimit !== undefined) $set.dailyRequestLimit = r.dailyRequestLimit;
  if (r.maxTotalRequests !== undefined) $set.maxTotalRequests = r.maxTotalRequests;
  if (r.maxQueryLimit !== undefined) $set.maxQueryLimit = r.maxQueryLimit;
  if (r.maxBatchSize !== undefined) $set.maxBatchSize = r.maxBatchSize;
  if (r.priceMultiplier !== undefined) $set.priceMultiplier = r.priceMultiplier;
  if (r.allowCacheBypass !== undefined) $set.allowCacheBypass = r.allowCacheBypass;
  if (r.sandboxMode !== undefined) $set.sandboxMode = r.sandboxMode;
  if (r.upstreamChannel !== undefined) $set.upstreamChannel = r.upstreamChannel;
  if (r.customRateLimits !== undefined) $set.customRateLimits = r.customRateLimits;
  if (r.startsAt !== undefined) $set.startsAt = r.startsAt;
  if (r.slidingDurationDays !== undefined) $set.slidingDurationDays = r.slidingDurationDays;
  if (r.statusReason !== undefined) $set.statusReason = r.statusReason;

  if (r.status !== undefined) {
    $set.status = r.status;
    $set.active = r.status === "active";
    if (r.status === "paused") $set.pausedAt = new Date();
    if (r.status === "suspended") $set.suspendedAt = new Date();
    if (r.status === "revoked") $set.revokedAt = new Date();
  }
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
  if (typeof input.active === "boolean" && r.status === undefined) {
    $set.active = input.active;
    $set.status = input.active ? "active" : "paused";
    if (!input.active) $set.pausedAt = new Date();
  }
  if (input.allowedOffers) {
    const clean = sanitizeOffers(input.allowedOffers);
    if (clean.length === 0) throw new Error("At least one offer must remain enabled.");
    if (input.ownerKeyId && current.keyType === "unlimited") {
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
