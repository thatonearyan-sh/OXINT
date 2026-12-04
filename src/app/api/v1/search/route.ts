import { guardV1ApiRequest } from "@/lib/v1-guard";
import { preflight } from "@/lib/api-http";
import { searchInput, quoteSearch } from "@/lib/api-input";
import { executeOsintSearch, LeakOsintError } from "@/lib/leakosint";
import { ApiError, jsonObject } from "@/lib/api-http";
import { billRequest, requireScopes } from "@/lib/v1-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = preflight("POST");
export const POST = guardV1ApiRequest("search", true, async ctx => {
  const input = searchInput(await jsonObject(ctx.req));
  const quote = quoteSearch(input);
  ctx.event.itemCount = input.query.length;
  ctx.event.action = input.query.length > 1 ? "batch" : "search";
  requireScopes(ctx, quote.required);
  return billRequest(ctx, input, quote.retail, async () => {
    const result = await executeOsintSearch({ ...input, keyMode: "personal" }).catch(err => {
      throw new ApiError(err instanceof LeakOsintError ? err.status : 502, "LOOKUP_FAILED", "Lookup Engine could not complete this search.");
    });
    const rate = ctx.rateLimit;
    const results = result.results.map(({ upstreamPriceUsd, ...r }, i) => ({
      ...r, billedCostUsd: ctx.apiKey.keyType === "unlimited" ? 0 : quote.breakdown[i].retailCostUsd,
    }));
    return { retailUsd: quote.retail, cacheHits: result.cacheHits, cacheItems: results.length,
      resultCount: results.reduce((n,r) => n + r.totalResults, 0), body: {
        ok: true, count: result.count, results, totalTimeSec: result.totalTimeSec,
        totalCostUsd: ctx.apiKey.keyType === "metered" && ctx.ownerDoc?.creditsUsd != null ? quote.retail : 0,
        cacheHits: result.cacheHits, keyMode: "personal", rateLimit: { remainingSecond: rate.remainingSec, remainingMinute: rate.remainingMin, remainingHour: rate.remainingHour, remainingDay: rate.remainingDay },
      } };
  });
});
