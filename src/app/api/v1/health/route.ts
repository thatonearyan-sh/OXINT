import { guardV1ApiRequest } from "@/lib/v1-guard";
import { preflight } from "@/lib/api-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = preflight("GET");
export const GET = guardV1ApiRequest("health", false, async ctx => {
  const rate = ctx.rateLimit;
  return {
    ok: true,
    service: "OXINT API",
    status: "operational",
    keyStatus: ctx.runtime.status,
    billingMode: ctx.runtime.billingMode,
    creditsUsd: ctx.runtime.balanceUsd,
    latencyMs: Math.round(performance.now() - ctx.started),
    expiresInSeconds: ctx.apiKey.expiresAt ? Math.max(0, Math.floor((+ctx.apiKey.expiresAt - Date.now()) / 1000)) : null,
    remaining: { second: rate.remainingSec, minute: rate.remainingMin, hour: rate.remainingHour, day: rate.remainingDay },
  };
});
