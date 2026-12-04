import { guardV1ApiRequest } from "@/lib/v1-guard";
import { preflight } from "@/lib/api-http";
import { toolInput, toolScopes, runTool } from "@/lib/api-input";
import { jsonObject } from "@/lib/api-http";
import { billRequest, requireScopes } from "@/lib/v1-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = preflight("POST");
export const POST = guardV1ApiRequest("tools", true, async ctx => {
  const input = toolInput(await jsonObject(ctx.req));
  ctx.event.action = input.action;
  ctx.event.itemCount = input.action === "address" ? input.count : input.inputs.length;
  requireScopes(ctx, [toolScopes[input.action]]);
  return billRequest(ctx, input, 0.002, async () => runTool(input));
});
