import { NextRequest, NextResponse } from "next/server";
import { resolveSessionFromRequest } from "@/lib/access-control";
import { mintApiKey } from "@/lib/api-keys";
import { checkRateLimit } from "@/lib/auth";
import { getMongoDb } from "@/lib/mongo";
import type { ApiUnlimitedPlanId } from "@/lib/offers";
import type { OrderDoc } from "@/lib/oxapay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated || ctx.role !== "key" || !ctx.keyId) {
    return NextResponse.json({ ok: false, error: "Sign in to your account." }, { status: 401, headers });
  }
  const db = await getMongoDb();
  if (!db) return NextResponse.json({ ok: false, error: "Service temporarily unavailable." }, { status: 503, headers });
  const orders = await db.collection<OrderDoc>("orders").find(
    { keyId: ctx.keyId, status: "paid", purchaseKind: "api_unlimited", apiKeyReady: true },
    { projection: { _id: 1, planId: 1, apiKeyExpiresAt: 1, apiKeyName: 1 } },
  ).limit(30).toArray();
  return NextResponse.json({ ok: true, orders: orders.map((order) => ({
    orderId: order._id,
    planId: order.planId,
    name: order.apiKeyName || "Unlimited API key",
    expiresAt: order.apiKeyExpiresAt,
  })) }, { headers });
}

export async function POST(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated || ctx.role !== "key" || !ctx.keyId) {
    return NextResponse.json({ ok: false, error: "Sign in to your account." }, { status: 401, headers });
  }
  const rl = await checkRateLimit(req, { bucket: "claim-api-key", maxRequests: 20, windowMs: 60_000 });
  if (!rl.allowed) return NextResponse.json({ ok: false, error: "Please wait before trying again." }, { status: 429, headers });
  let orderId: unknown;
  try { orderId = (await req.json()).orderId; }
  catch { return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400, headers }); }
  if (typeof orderId !== "string" || !/^[A-Z0-9]{8,32}$/.test(orderId)) {
    return NextResponse.json({ ok: false, error: "Invalid order ID." }, { status: 400, headers });
  }
  const db = await getMongoDb();
  if (!db) return NextResponse.json({ ok: false, error: "Service temporarily unavailable." }, { status: 503, headers });
  try {
    // A retried or concurrent transaction can commit at most one key for an order.
    // Neither the order nor the API key document stores a recoverable secret.
    const result = await db.client.withSession((session) => session.withTransaction(async () => {
      const orders = db.collection<OrderDoc>("orders");
      const order = await orders.findOne({
        _id: orderId as string, keyId: ctx.keyId, status: "paid", purchaseKind: "api_unlimited", apiKeyReady: true,
      }, { session });
      if (!order) throw Error("NOT_READY");
      if (order.apiKeyExpiresAt && order.apiKeyExpiresAt <= new Date()) throw Error("EXPIRED");
      const minted = await mintApiKey({
        ownerKeyId: ctx.keyId!, clientId: ctx.clientId || "CLIENT",
        name: order.apiKeyName || "Unlimited API key", keyType: "unlimited", allowedOffers: order.selectedOffers,
        planDurationId: (order.planId || "api_1m") as ApiUnlimitedPlanId,
        expiresAt: order.apiKeyExpiresAt ?? null, chargeAccountFee: false, tx: { db, session },
      });
      const updated = await orders.updateOne(
        { _id: order._id, apiKeyReady: true },
        { $set: { apiKeyId: minted.apiKey.id, apiKeyClaimedAt: new Date() }, $unset: { apiKeyReady: "" } },
        { session },
      );
      if (!updated.modifiedCount) throw Error("NOT_READY");
      return minted;
    }));
    if (!result) throw Error("NOT_READY");
    return NextResponse.json({ ok: true, apiKey: result.apiKey, secret: result.secret }, { headers });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    const message = reason === "NOT_READY" ? "This key has already been claimed or is unavailable."
      : reason === "EXPIRED" ? "This API plan has expired."
      : "Could not claim the key. Please try again.";
    return NextResponse.json({ ok: false, error: message }, { status: reason === "NOT_READY" ? 409 : reason === "EXPIRED" ? 410 : 503, headers });
  }
}
