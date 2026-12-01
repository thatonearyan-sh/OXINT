import { after, NextRequest, NextResponse } from "next/server";
import { resolveSessionFromRequest } from "@/lib/access-control";
import { analyzePan } from "@/lib/pan";
import { recordUserActivity } from "@/lib/user-activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role === "key" && !ctx.allowedOffers.includes("pan_decoder")) {
    return NextResponse.json({ ok: false, error: "PAN decoder not included in your plan." }, { status: 403 });
  }

  let body: { pan?: string | string[] };
  try {
    body = (await req.json()) as { pan?: string | string[] };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const rawList = Array.isArray(body.pan) ? body.pan : [body.pan ?? ""];
  const cleaned = rawList
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 50);

  if (cleaned.length === 0) {
    return NextResponse.json({ ok: false, error: "Provide at least one PAN number." }, { status: 400 });
  }

  const results = cleaned.map((item) => analyzePan(item));

  after(() =>
    recordUserActivity({
      req,
      ownerKeyId: ctx.keyId || (ctx.role === "root" ? "root" : "global"),
      clientId: ctx.clientId || (ctx.role === "root" ? "ROOT" : "GLOBAL"),
      entryType: "tool",
      source: "web",
      action: "pan",
      queryDisplay: cleaned.length > 1 ? `PAN Batch (${cleaned.length})` : `PAN: ${cleaned[0]}`,
      rawQuery: cleaned.length > 1 ? cleaned : cleaned[0],
      totalDatabases: 1,
      totalResults: results.filter((r) => r.ok).length,
      billedCostUsd: 0,
      upstreamCostUsd: 0,
      responseSnapshot: { count: results.length, validCount: results.filter((r) => r.ok).length },
    })
  );

  return NextResponse.json({
    ok: true,
    count: results.length,
    results,
  });
}
