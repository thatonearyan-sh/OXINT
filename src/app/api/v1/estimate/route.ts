import { guardV1ApiRequest } from "@/lib/v1-guard";
import { preflight } from "@/lib/api-http";
import { searchInput, quoteSearch } from "@/lib/api-input";
import { jsonObject } from "@/lib/api-http";
import { withinCap, monthOf } from "@/lib/api-billing";
import { missingScopes } from "@/lib/v1-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = preflight("POST");
export const POST = guardV1ApiRequest("estimate", false, async ctx => {
  const input = searchInput(await jsonObject(ctx.req));
  const { retail, breakdown, required } = quoteSearch(input);
  const missing = missingScopes(ctx, required);
  const balance = ctx.ownerDoc?.creditsUsd ?? null;
  const metered = ctx.apiKey.keyType === "metered" && balance !== null;
  const estimatedCostUsd = metered ? retail : 0;
  ctx.event.itemCount = input.query.length;
  return { ok: true, count: input.query.length, estimatedCostUsd, retailCostUsd: retail, requiredOffers: required, ...missing,
    wouldSucceedWithBalance: !missing.missingKeyScopes.length && !missing.missingOwnerScopes.length && (balance === null || balance >= estimatedCostUsd) && withinCap(ctx.apiKey, estimatedCostUsd, monthOf(new Date())),
    queryBreakdown: breakdown.map(q => ({ ...q, estimatedCostUsd: metered ? q.retailCostUsd : 0 })) };
});
