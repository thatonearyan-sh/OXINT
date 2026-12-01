import { NextRequest, NextResponse } from "next/server";
import { resolveSessionFromRequest } from "@/lib/access-control";
import {
  hideUserHistoryForOwner,
  hideUserSavedRecords,
  listUserHistoryForOwner,
  listUserSavedForOwner,
  updateUserSavedNote,
  upsertUserSavedRecord,
} from "@/lib/user-activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveOwnerScope(ctx: Awaited<ReturnType<typeof resolveSessionFromRequest>>) {
  const ownerKeyId = ctx.keyId || (ctx.role === "root" ? "root" : "global");
  const clientId = ctx.clientId || (ctx.role === "root" ? "ROOT" : "GLOBAL");
  return { ownerKeyId, clientId };
}

export async function GET(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const { ownerKeyId } = resolveOwnerScope(ctx);
  const [rawHistory, rawSaved] = await Promise.all([
    listUserHistoryForOwner(ownerKeyId, { limit: 40, onlySearches: true }),
    listUserSavedForOwner(ownerKeyId, { limit: 200 }),
  ]);

  const history = rawHistory
    .filter((h) => h.responseSnapshot && "results" in h.responseSnapshot)
    .map((h) => ({
      id: h._id,
      queryDisplay: h.queryDisplay,
      rawQuery: h.rawQuery,
      limit: h.limit ?? 100,
      mode: h.mode ?? "smart",
      createdAt: h.createdAt.toISOString(),
      totalDatabases: h.totalDatabases,
      totalResults: h.totalResults,
      response: h.responseSnapshot,
    }));

  const savedRecords = rawSaved.map((s) => ({
    id: s.savedId,
    database: s.database,
    query: s.query,
    savedAt: s.savedAt,
    record: s.record,
    note: s.note || "",
  }));

  return NextResponse.json(
    { ok: true, history, savedRecords },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const { ownerKeyId, clientId } = resolveOwnerScope(ctx);
  let body: {
    action?: "save" | "bulk_sync";
    item?: {
      id: string;
      database: string;
      query: string;
      savedAt?: string;
      record: Record<string, unknown>;
      note?: string;
    };
    savedRecords?: Array<{
      id: string;
      database: string;
      query: string;
      savedAt?: string;
      record: Record<string, unknown>;
      note?: string;
    }>;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  if (body.item && typeof body.item.id === "string") {
    await upsertUserSavedRecord({
      ownerKeyId,
      clientId,
      savedId: body.item.id,
      database: String(body.item.database || ""),
      query: String(body.item.query || ""),
      savedAt: body.item.savedAt,
      record: body.item.record || {},
      note: typeof body.item.note === "string" ? body.item.note : "",
    });
  } else if (Array.isArray(body.savedRecords)) {
    for (const s of body.savedRecords.slice(0, 100)) {
      if (!s || typeof s.id !== "string") continue;
      await upsertUserSavedRecord({
        ownerKeyId,
        clientId,
        savedId: s.id,
        database: String(s.database || ""),
        query: String(s.query || ""),
        savedAt: s.savedAt,
        record: s.record || {},
        note: typeof s.note === "string" ? s.note : "",
      });
    }
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const { ownerKeyId } = resolveOwnerScope(ctx);
  let body: { savedId?: string; note?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  if (!body.savedId || typeof body.note !== "string") {
    return NextResponse.json({ ok: false, error: "savedId and note required." }, { status: 400 });
  }

  await updateUserSavedNote(ownerKeyId, body.savedId, body.note);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const { ownerKeyId } = resolveOwnerScope(ctx);
  const kind = req.nextUrl.searchParams.get("kind");
  const savedId = req.nextUrl.searchParams.get("id") || undefined;

  if (kind === "history") {
    await hideUserHistoryForOwner(ownerKeyId);
  } else if (kind === "saved") {
    await hideUserSavedRecords(ownerKeyId, savedId);
  } else {
    return NextResponse.json({ ok: false, error: "Specify kind=history or kind=saved." }, { status: 400 });
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
