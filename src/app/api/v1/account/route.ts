import { guardV1ApiRequest } from "@/lib/v1-guard";
import { preflight } from "@/lib/api-http";
import { effectiveRateWindows, sanitizeBuyerApiKey } from "@/lib/api-keys";
import { creditsToApproxSearches } from "@/lib/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = preflight("GET");
export const GET = guardV1ApiRequest("account", false, async ctx => {
  const { runtime } = ctx;
  const creditsUsd = runtime.balanceUsd;
  return {
    ok: true,
    status: runtime.status,
    statusReason: ctx.apiKey.statusReason ?? null,
    apiKey: sanitizeBuyerApiKey(ctx.apiKey, ctx.ownerDoc),
    account: {
      billingMode: runtime.billingMode,
      creditsUsd,
      approxSearchesLeft: creditsUsd === null ? null : creditsToApproxSearches(creditsUsd),
      monthlySpendRemainingUsd: runtime.monthlyRemainingUsd,
      lifetimeSpendRemainingUsd: runtime.lifetimeRemainingUsd,
      totalRequestsRemaining: runtime.requestsRemaining,
      active: runtime.status === "active",
    },
    rateLimits: effectiveRateWindows(ctx.apiKey),
  };
});
