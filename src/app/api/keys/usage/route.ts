import type { NextRequest } from "next/server";
import { resolveSessionFromRequest } from "@/lib/access-control";
import type { ApiKeyDoc } from "@/lib/api-keys";
import { ApiError, publicFailure } from "@/lib/api-http";
import { latestDelivery } from "@/lib/api-webhooks";
import { usageView } from "@/lib/api-usage";
import { database } from "@/lib/v1-guard";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const ctx = await resolveSessionFromRequest(req);
    if (!ctx.authenticated) throw new ApiError(401, "UNAUTHORIZED", "Sign in to view usage.");
    const ownerKeyId = ctx.keyId || (ctx.role === "root" ? "root" : "global");
    const db = await database();
    const id = req.nextUrl.searchParams.get("apiKeyId") ?? "";
    const filter = ctx.role === "root" ? { _id: id } : { _id: id, ownerKeyId };
    if (!await db.collection<ApiKeyDoc>("api_keys").findOne(filter, { projection: { _id: 1 } })) throw new ApiError(404, "KEY_NOT_FOUND", "API key not found.");
    const [usage, delivery] = await Promise.all([usageView(db, id, req.nextUrl), latestDelivery(db, id)]);
    return Response.json({ ...usage, latestDelivery: delivery }, { headers });
  } catch (err) {
    const failure = publicFailure(err);
    return Response.json(failure.body, { status: failure.status, headers });
  }
}
