import type { NextRequest } from "next/server";
import { authenticateDeveloperApiKey, enforceApiKeyRateLimits, getCurrentRateRemaining, sanitizeApiKeyDoc, type ApiKeyDoc, type ApiRateLimitOutcome } from "./api-keys.ts";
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
  rateLimit: ApiRateLimitOutcome; event: UsageEvent;
}
export async function database() {
  const db = await getMongoDb();
  if (!db) throw new ApiError(503, "SERVICE_UNAVAILABLE", "OXINT API is temporarily unavailable.");
  return db;
}

export function missingScopes(ctx: ApiContext, scopes: OfferId[]) {
  return { missingKeyScopes: scopes.filter(s => !ctx.apiKey.allowedOffers.includes(s)),
    missingOwnerScopes: scopes.filter(s => ctx.apiKey.keyType === "metered" && ctx.ownerDoc && !ctx.ownerDoc.allowedOffers.includes(s)) };
}

export function requireScopes(ctx: ApiContext, scopes: OfferId[]) {
  const { missingKeyScopes, missingOwnerScopes } = missingScopes(ctx, scopes);
  if (missingKeyScopes.length) throw new ApiError(403, "FORBIDDEN_API_SCOPE", "The key requires the " + missingKeyScopes[0] + " scope.");
  if (missingOwnerScopes.length) throw new ApiError(403, "FORBIDDEN_ACCOUNT_SCOPE", "The account requires the " + missingOwnerScopes[0] + " service.");
}

export async function billRequest(ctx: ApiContext, payload: unknown, maxUsd: number, execute: () => Promise<Execution>) {
  const result = await bill({ db: await database(), key: ctx.apiKey, balance: ctx.ownerDoc?.creditsUsd ?? null, endpoint: ctx.event.endpoint, action: ctx.event.action,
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
    try {
      const auth = await authenticateDeveloperApiKey(req);
      key = auth.apiKey;
      if (!auth.ok) throw new ApiError(auth.status, auth.code, auth.error);
      key = auth.apiKey;
      if (!ipAllowed(getClientIp(req), key.allowedIps) || !originAllowed(req.headers, key.allowedOrigins)) throw new ApiError(403, "KEY_POLICY_DENIED", "Request is outside the key's access policy.");
      const rate = await (consume ? enforceApiKeyRateLimits : getCurrentRateRemaining)(key._id);
      headers = rate.headers;
      if (!rate.allowed) throw new ApiError(429, "API_RATE_LIMIT", "Rate limit exceeded.", { window: rate.failedWindow, retryAfterSec: rate.retryAfterSec, rateLimit: sanitizeApiKeyDoc(key) });
      body = await handle({ started: start, req, apiKey: key, ownerDoc: auth.ownerDoc, rateLimit: rate, event });
      if (event.replayed) headers["X-Idempotent-Replay"] = "true";
    } catch (err) {
      const failure = publicFailure(err);
      event.status = failure.status;
      Object.assign(headers, failure.headers);
      body = failure.body;
    }
    if (key) {
      event.durationMs = Math.round(performance.now() - start);
      const entryType = endpoint === "search" ? "search" : endpoint === "enrich" ? "enrich" : "tool";
      const display = event.action + (event.itemCount ? " (" + event.itemCount + " items)" : "");
      await recordUserActivity({ ownerKeyId: key.ownerKeyId, clientId: key.clientId, entryType, source: "api", apiKeyId: key._id,
        action: event.action, queryDisplay: display, rawQuery: "", cacheHits: event.cacheHits, totalResults: event.totalResults, billedCostUsd: event.billedCostUsd, telemetry: event }).catch(() => undefined);
    }
    return apiResponse(id, body, event.status, headers);
  };
}
