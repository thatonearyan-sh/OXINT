import type { NextRequest } from "next/server";
import {
  authenticateDeveloperApiKey,
  effectiveRateWindows,
  enforceApiKeyRateLimits,
  enforceReadRateLimits,
  getCurrentRateRemaining,
  resolveKeyRuntimeState,
  resolveWalletMode,
  type ApiKeyDoc,
  type ApiRateLimitOutcome,
} from "./api-keys.ts";
import type { AccessKeyDoc } from "./access-control.ts";
import { getClientIp } from "./auth.ts";
import { ApiError, apiResponse, publicFailure, requestId } from "./api-http.ts";
import { ipAllowed, originAllowed } from "./api-policy.ts";
import { getMongoDb } from "./mongo.ts";
import { bill, type Execution } from "./api-billing.ts";
import { recordUserActivity } from "./user-activity.ts";
import type { OfferId } from "./offers.ts";
import type { UsageEvent } from "./api-usage.ts";

export interface ApiContext {
  started: number; req: NextRequest; apiKey: ApiKeyDoc; ownerDoc: AccessKeyDoc | null;
  runtime: ReturnType<typeof resolveKeyRuntimeState>;
  rateLimit: ApiRateLimitOutcome; event: UsageEvent;
}
export async function database() {
  const db = await getMongoDb();
  if (!db) throw new ApiError(503, "SERVICE_UNAVAILABLE", "OXINT API is temporarily unavailable.");
  return db;
}

export function missingScopes(ctx: ApiContext, scopes: OfferId[]) {
  const unique = [...new Set(scopes)];
  const ownerLinked = resolveWalletMode(ctx.apiKey) === "owner";
  return { missingKeyScopes: unique.filter(s => !ctx.apiKey.allowedOffers.includes(s)),
    missingOwnerScopes: unique.filter(s => ownerLinked && ctx.ownerDoc && !ctx.ownerDoc.allowedOffers.includes(s)) };
}

export function requireScopes(ctx: ApiContext, scopes: OfferId[]) {
  const { missingKeyScopes, missingOwnerScopes } = missingScopes(ctx, scopes);
  if (missingKeyScopes.length) throw new ApiError(403, "FORBIDDEN_API_SCOPE", "The key requires the " + missingKeyScopes[0] + " scope.", { missingScope: missingKeyScopes[0] });
  if (missingOwnerScopes.length) throw new ApiError(403, "FORBIDDEN_ACCOUNT_SCOPE", "The key requires the " + missingOwnerScopes[0] + " service.", { missingScope: missingOwnerScopes[0] });
}

export async function billRequest(ctx: ApiContext, payload: unknown, maxUsd: number, execute: () => Promise<Execution>) {
  const result = await bill({ db: await database(), key: ctx.apiKey, balance: ctx.runtime.balanceUsd, endpoint: ctx.event.endpoint, action: ctx.event.action,
    header: ctx.req.headers.get("idempotency-key"), requestId: ctx.event.requestId, payload, maxUsd, execute });
  Object.assign(ctx.event, { replayed: result.replayed, billedCostUsd: result.charged, cacheHits: result.cacheHits ?? 0, cacheItems: result.cacheItems ?? 0, totalResults: result.resultCount ?? 0, status: result.status });
  return result.body;
}

export function guardV1ApiRequest(endpoint: string, consume: boolean, handle: (ctx: ApiContext) => Promise<object>) {
  return async (req: NextRequest) => {
    const start = performance.now();
    const id = requestId();
    const event: UsageEvent = { requestId: id, endpoint, action: endpoint, status: 200, durationMs: 0, billedCostUsd: 0, itemCount: 0, totalResults: 0, cacheHits: 0, cacheItems: 0, replayed: false };
    let key: ApiKeyDoc | undefined;
    let headers: Record<string, string> = {};
    let body: object;
    let authMs = 0, limitsMs = 0, operationMs = 0, activityMs = 0;
    let stage: "auth" | "limits" | "operation" | "none" = "auth";
    let phase = performance.now();
    try {
      const auth = await authenticateDeveloperApiKey(req);
      authMs = performance.now() - phase; stage = "none";
      key = auth.apiKey;
      if (!auth.ok) throw new ApiError(auth.status, auth.code, auth.error);
      key = auth.apiKey;
      if (!ipAllowed(getClientIp(req), key.allowedIps)) throw new ApiError(403, "IP_NOT_ALLOWED", "Client IP is not on this key's allowlist.");
      if (!originAllowed(req.headers, key.allowedOrigins)) throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "Origin is not allowed for this API key.");
      const { runtime } = auth;
      const diagnosticRoute = endpoint === "account" || endpoint === "usage";
      const softFinancial = runtime.status === "depleted" || runtime.status === "spend_limit_reached";
      if (!diagnosticRoute && runtime.status !== "active" && !(endpoint === "estimate" && softFinancial)) {
        throw new ApiError(runtime.errorStatus, runtime.errorCode, runtime.errorMessage, {
          keyStatus: runtime.status,
          ...(key.statusReason ? { reason: key.statusReason } : {}),
          ...(key.expiresAt ? { expiredAt: key.expiresAt.toISOString() } : {}),
          ...(key.startsAt ? { startsAt: key.startsAt.toISOString() } : {}),
        });
      }
      phase = performance.now(); stage = "limits";
      let rate: ApiRateLimitOutcome;
      if (!consume) {
        // These are independent buckets. Read them together without changing work-quota counts.
        const [readRate, currentRate] = await Promise.all([
          enforceReadRateLimits(key._id), getCurrentRateRemaining(key._id, key),
        ]);
        if (!readRate.allowed) {
          headers = readRate.headers;
          throw new ApiError(429, "API_RATE_LIMIT", "Status check rate limit exceeded.", { retryAfterSec: readRate.retryAfterSec });
        }
        rate = currentRate;
      } else {
        rate = await enforceApiKeyRateLimits(key._id, key);
      }
      headers = rate.headers;
      if (!rate.allowed) {
        throw new ApiError(429, "API_RATE_LIMIT", "Rate limit exceeded.", {
          window: rate.failedWindow,
          retryAfterSec: rate.retryAfterSec,
          limits: effectiveRateWindows(key),
        });
      }
      limitsMs = performance.now() - phase;
      phase = performance.now(); stage = "operation";
      body = await handle({ started: start, req, apiKey: key, ownerDoc: auth.ownerDoc, runtime, rateLimit: rate, event });
      operationMs = performance.now() - phase; stage = "none";
      if (event.replayed) headers["X-Idempotent-Replay"] = "true";
    } catch (err) {
      if (stage === "auth") authMs = performance.now() - phase;
      else if (stage === "limits") limitsMs = performance.now() - phase;
      else if (stage === "operation") operationMs = performance.now() - phase;
      const failure = publicFailure(err);
      event.status = failure.status;
      Object.assign(headers, failure.headers);
      body = failure.body;
    }
    if (key) {
      event.durationMs = Math.round(performance.now() - start);
      const entryType = endpoint === "search" ? "search" : endpoint === "enrich" ? "enrich" : "tool";
      const display = event.action + (event.itemCount ? " (" + event.itemCount + " items)" : "");
      const activityStart = performance.now();
      await recordUserActivity({ ownerKeyId: key.ownerKeyId, clientId: key.clientId, entryType, source: "api", apiKeyId: key._id,
        action: event.action, queryDisplay: display, rawQuery: "", cacheHits: event.cacheHits, totalResults: event.totalResults, billedCostUsd: event.billedCostUsd, telemetry: event }).catch(() => undefined);
      activityMs = performance.now() - activityStart;
    }
    headers["Server-Timing"] = `auth;dur=${authMs.toFixed(1)}, limits;dur=${limitsMs.toFixed(1)}, operation;dur=${operationMs.toFixed(1)}, activity;dur=${activityMs.toFixed(1)}, total;dur=${(performance.now() - start).toFixed(1)}`;
    return apiResponse(id, body, event.status, headers);
  };
}
