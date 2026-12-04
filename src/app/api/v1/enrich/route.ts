import { billRequest, guardV1ApiRequest, requireScopes } from "@/lib/v1-guard";
import { ApiError, jsonObject, preflight } from "@/lib/api-http";
import { enrichInput, enrichScopes, runEnrich } from "@/lib/api-input";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = preflight("POST");
export const POST = guardV1ApiRequest("enrich", true, async ctx => {
  const input = enrichInput(await jsonObject(ctx.req));
  if (input.bypassCache && ctx.apiKey.allowCacheBypass === false) {
    throw new ApiError(403, "CACHE_BYPASS_DISABLED", "Cache bypass is disabled for this API key.");
  }
  ctx.event.action = input.batch ? "batch" : input.items[0].type;
  ctx.event.itemCount = input.items.length;
  requireScopes(ctx, input.items.map(item => enrichScopes[item.type]));
  return billRequest(ctx, input, input.items.length * 0.005, () => runEnrich(input));
});
