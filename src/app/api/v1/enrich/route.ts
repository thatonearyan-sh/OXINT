import { guardV1ApiRequest } from "@/lib/v1-guard";
import { preflight } from "@/lib/api-http";
import { enrichInput, enrichScopes, runEnrich } from "@/lib/api-input";
import { jsonObject } from "@/lib/api-http";
import { billRequest, requireScopes } from "@/lib/v1-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = preflight("POST");
export const POST = guardV1ApiRequest("enrich", true, async ctx => {
  const input = enrichInput(await jsonObject(ctx.req));
  ctx.event.action = input.batch ? "batch" : input.items[0].type;
  ctx.event.itemCount = input.items.length;
  requireScopes(ctx, input.items.map(item => enrichScopes[item.type]));
  return billRequest(ctx, input, input.items.length * 0.005, () => runEnrich(input));
});
