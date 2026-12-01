import { NextRequest, NextResponse } from "next/server";
import { kickSessionById, resolveSessionFromRequest, type SessionDoc } from "@/lib/access-control";
import { listApiKeysForOwner } from "@/lib/api-keys";
import { getMongoDb, hasMongoDb } from "@/lib/mongo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  if (ctx.role !== "key" || !ctx.keyId) {
    return NextResponse.json(
      {
        ok: true,
        account: {
          role: ctx.role,
          clientId: ctx.role === "root" ? "VAULT" : "GLOBAL",
          fullName: ctx.label || "System Access",
          email: "",
          planTier: ctx.planTier || ctx.role,
          passType: "lifetime",
          passActive: true,
          passExpiresAt: null,
          maxSessions: 0,
          maxQueryLimit: 10000,
          maxBatchSize: 25,
          freeApiKeySlots: ctx.freeApiKeySlots ?? 10,
          creditsUsd: null,
          dailyFreeRemaining: null,
          dailyFreeEffectiveLimit: null,
          allowedOffers: ctx.allowedOffers,
        },
        sessions: [],
        orders: [],
        apiKeysCount: 0,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = hasMongoDb() ? await getMongoDb() : null;
  if (!db) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 });
  }

  const now = new Date();
  const [sessions, apiKeys, orders] = await Promise.all([
    db
      .collection<SessionDoc>("sessions")
      .find({ keyId: ctx.keyId, expiresAt: { $gt: now } })
      .sort({ lastSeenAt: -1 })
      .toArray(),
    listApiKeysForOwner(ctx.keyId),
    db
      .collection("orders")
      .find({
        $or: [
          { targetKeyId: ctx.keyId },
          { keyId: ctx.keyId },
          ...(ctx.clientId ? [{ clientId: ctx.clientId }] : []),
        ],
      })
      .sort({ createdAt: -1 })
      .limit(25)
      .project({ claimTokenDigest: 0, encryptedPasscode: 0, encryptedApiSecret: 0 })
      .toArray(),
  ]);

  return NextResponse.json(
    {
      ok: true,
      account: {
        role: ctx.role,
        clientId: ctx.clientId,
        fullName: ctx.fullName,
        email: ctx.email,
        planTier: ctx.planTier,
        passType: ctx.passType,
        passActive: ctx.passActive,
        passExpiresAt: ctx.passExpiresAt,
        maxQueryLimit: ctx.maxQueryLimit,
        maxBatchSize: ctx.maxBatchSize,
        freeApiKeySlots: ctx.freeApiKeySlots ?? 0,
        creditsUsd: ctx.creditsUsd,
        dailyFreeRemaining: ctx.dailyFreeRemaining,
        dailyFreeEffectiveLimit: ctx.dailyFreeEffectiveLimit,
        dailyFreeUsed: ctx.dailyFreeUsed,
        allowedOffers: ctx.allowedOffers,
      },
      sessions: sessions.map((s) => ({
        sessionId: s._id,
        isCurrent: s._id === ctx.sessionId,
        ipHash: s.ipHash,
        userAgentShort: s.userAgentShort,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
      })),
      apiKeysCount: apiKeys.length,
      orders: orders.map((o) => ({
        orderId: o._id,
        orderType: o.orderType || "new",
        purchaseKind: o.purchaseKind || "package",
        planId: o.planId || null,
        amountUsd: Number(o.amountUsd || 0),
        bonusUsd: Number(o.bonusUsd || 0),
        creditedUsd: Number(o.creditedUsd || 0),
        status: String(o.status || "pending"),
        payLink: o.status === "pending" ? o.oxapayPayUrl || null : null,
        createdAt: o.createdAt instanceof Date ? o.createdAt.toISOString() : String(o.createdAt || ""),
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated || ctx.role !== "key" || !ctx.keyId) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { sessionId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }
  if (!body.sessionId) {
    return NextResponse.json({ ok: false, error: "sessionId required." }, { status: 400 });
  }

  const db = await getMongoDb();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 });
  }

  const ownsSession = await db
    .collection<SessionDoc>("sessions")
    .findOne({ _id: body.sessionId, keyId: ctx.keyId });
  if (!ownsSession) {
    return NextResponse.json({ ok: false, error: "Session not found." }, { status: 404 });
  }

  await kickSessionById(body.sessionId);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
