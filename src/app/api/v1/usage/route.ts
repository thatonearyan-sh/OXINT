import { guardV1ApiRequest } from "@/lib/v1-guard";
import { preflight } from "@/lib/api-http";
import { usageView } from "@/lib/api-usage";
import { database } from "@/lib/v1-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = preflight("GET");
export const GET = guardV1ApiRequest("usage", false, async ctx => {
  return usageView(await database(), ctx.apiKey._id, new URL(ctx.req.url));
});
