import { guardV1ApiRequest, missingScopes } from "@/lib/v1-guard";
import { ApiError, jsonObject, preflight } from "@/lib/api-http";
import { quoteSearch, searchInput } from "@/lib/api-input";
import { monthOf, withinCap, withinLifetimeCap } from "@/lib/api-billing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = preflight("POST");
export const POST = guardV1ApiRequest("estimate", false, async ctx => {
  const raw = searchInput(await jsonObject(ctx.req));
  const maxBatch = ctx.apiKey.maxBatchSize ?? 25;
  if (raw.query.length > maxBatch) {
    throw new ApiError(400, "BATCH_LIMIT_EXCEEDED", `This API key allows up to ${maxBatch} queries per batch.`);
  }
  const maxLimit = ctx.apiKey.maxQueryLimit ?? 10000;
  const input = { ...raw, limit: Math.min(raw.limit, maxLimit) };
  const { retail, breakdown, required } = quoteSearch(input);
  const missing = missingScopes(ctx, required);
  const multiplier = ctx.apiKey.priceMultiplier ?? 1;
  const scaledRetail = Math.round(retail * multiplier * 1e6) / 1e6;
  const balance = ctx.runtime.balanceUsd;
  const unlimited = ctx.runtime.billingMode === "unlimited";
  const estimatedCostUsd = unlimited ? 0 : scaledRetail;
  ctx.event.itemCount = input.query.length;
  const withinQuotas =
    !missing.missingKeyScopes.length &&
    !missing.missingOwnerScopes.length &&
    (unlimited ||
      ((balance === null || balance >= estimatedCostUsd) &&
        withinCap(ctx.apiKey, estimatedCostUsd, monthOf(new Date())) &&
        withinLifetimeCap(ctx.apiKey, estimatedCostUsd)));
  return {
    ok: true,
    count: input.query.length,
    estimatedCostUsd,
    retailCostUsd: scaledRetail,
    requiredOffers: required,
    ...missing,
    wouldSucceedWithBalance: withinQuotas,
    queryBreakdown: breakdown.map(q => {
      const scaled = Math.round(q.retailCostUsd * multiplier * 1e6) / 1e6;
      return { query: q.query, retailCostUsd: scaled, estimatedCostUsd: unlimited ? 0 : scaled };
    }),
  };
});
