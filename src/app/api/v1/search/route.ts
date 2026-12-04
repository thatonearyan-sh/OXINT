import { billRequest, guardV1ApiRequest, requireScopes } from "@/lib/v1-guard";
import { ApiError, jsonObject, preflight } from "@/lib/api-http";
import { quoteSearch, searchInput } from "@/lib/api-input";
import { resolveWalletMode } from "@/lib/api-keys";
import { buildSandboxSearchResponse, executeOsintSearch, LeakOsintError } from "@/lib/leakosint";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = preflight("POST");
export const POST = guardV1ApiRequest("search", true, async ctx => {
  const raw = searchInput(await jsonObject(ctx.req));
  const maxBatch = ctx.apiKey.maxBatchSize ?? 25;
  if (raw.query.length > maxBatch) {
    throw new ApiError(400, "BATCH_LIMIT_EXCEEDED", `This API key allows up to ${maxBatch} queries per batch.`);
  }
  if (raw.bypassCache && ctx.apiKey.allowCacheBypass === false) {
    throw new ApiError(403, "CACHE_BYPASS_DISABLED", "Cache bypass is disabled for this API key.");
  }
  const input = { ...raw, limit: Math.min(raw.limit, ctx.apiKey.maxQueryLimit ?? 10000) };
  const quote = quoteSearch(input);
  ctx.event.itemCount = input.query.length;
  ctx.event.action = input.query.length > 1 ? "batch" : "search";
  requireScopes(ctx, quote.required);

  if (ctx.apiKey.sandboxMode) {
    return billRequest(ctx, input, 0, async () => {
      const sb = buildSandboxSearchResponse(input);
      const rate = ctx.rateLimit;
      const results = sb.results.map(({ upstreamPriceUsd, ...r }) => {
        void upstreamPriceUsd;
        return { ...r, billedCostUsd: 0 };
      });
      return {
        retailUsd: 0,
        cacheHits: 0,
        cacheItems: results.length,
        resultCount: results.reduce((n, r) => n + r.totalResults, 0),
        body: {
          ok: true,
          sandbox: true,
          count: sb.count,
          results,
          totalTimeSec: sb.totalTimeSec,
          totalCostUsd: 0,
          cacheHits: 0,
          keyMode: "personal",
          rateLimit: {
            remainingSecond: rate.remainingSec,
            remainingMinute: rate.remainingMin,
            remainingHour: rate.remainingHour,
            remainingDay: rate.remainingDay,
          },
        },
      };
    });
  }

  const multiplier = ctx.apiKey.priceMultiplier ?? 1;
  const unlimited = resolveWalletMode(ctx.apiKey) === "unlimited";
  return billRequest(ctx, input, quote.retail, async () => {
    const result = await executeOsintSearch({
      ...input,
      channelPolicy: ctx.apiKey.upstreamChannel || "auto",
    }).catch(err => {
      throw new ApiError(err instanceof LeakOsintError ? err.status : 502, "LOOKUP_FAILED", "Lookup Engine could not complete this search.");
    });
    const rate = ctx.rateLimit;
    const results = result.results.map(({ upstreamPriceUsd, ...r }, i) => {
      void upstreamPriceUsd;
      const scaled = Math.round(quote.breakdown[i].retailCostUsd * multiplier * 1e6) / 1e6;
      return { ...r, billedCostUsd: unlimited ? 0 : scaled };
    });
    const totalScaled = Math.round(quote.retail * multiplier * 1e6) / 1e6;
    return {
      retailUsd: quote.retail,
      cacheHits: result.cacheHits,
      cacheItems: results.length,
      resultCount: results.reduce((n, r) => n + r.totalResults, 0),
      body: {
        ok: true,
        count: result.count,
        results,
        totalTimeSec: result.totalTimeSec,
        totalCostUsd: unlimited ? 0 : totalScaled,
        cacheHits: result.cacheHits,
        keyMode: "personal",
        rateLimit: {
          remainingSecond: rate.remainingSec,
          remainingMinute: rate.remainingMin,
          remainingHour: rate.remainingHour,
          remainingDay: rate.remainingDay,
        },
      },
    };
  });
});
