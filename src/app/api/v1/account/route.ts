import { guardV1ApiRequest } from "@/lib/v1-guard";
import { preflight } from "@/lib/api-http";
import { sanitizeApiKeyDoc } from "@/lib/api-keys";
import { API_RATE_LIMIT_WINDOWS, creditsToApproxSearches } from "@/lib/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = preflight("GET");
export const GET = guardV1ApiRequest("account", false, async ctx => {
  const creditsUsd = ctx.ownerDoc?.creditsUsd ?? null;
  return { ok: true, apiKey: sanitizeApiKeyDoc(ctx.apiKey), account: {
    clientId: ctx.apiKey.clientId, creditsUsd, approxSearchesLeft: creditsUsd === null ? null : creditsToApproxSearches(creditsUsd),
    active: ctx.ownerDoc?.active ?? true,
  }, rateLimits: API_RATE_LIMIT_WINDOWS };
});
