import { NextRequest, NextResponse } from "next/server";
import { isValidEmail, normalizeEmail } from "@/lib/access-control";
import { checkRateLimit } from "@/lib/auth";
import { getMongoDb, hasMongoDb } from "@/lib/mongo";
import {
  decryptOrderPasscode,
  fulfillPaidOrder,
  inquireOxaPayPayment,
  verifyOxaPayPaidAmount,
  type OrderDoc,
} from "@/lib/oxapay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(req, { bucket: "order-lookup", maxRequests: 15, windowMs: 15 * 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many lookups. Retry in ${rl.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: { orderId?: string; email?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  const orderId = (body.orderId || "").trim().toUpperCase();
  const email = normalizeEmail(body.email || "");
  if (!orderId || !isValidEmail(email)) {
    return NextResponse.json(
      { ok: false, error: "Provide both your Order ID (e.g. OX...) and checkout email." },
      { status: 400 }
    );
  }

  if (!hasMongoDb()) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 });
  }
  const db = await getMongoDb();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Database connection failed." }, { status: 503 });
  }

  let order = await db.collection<OrderDoc>("orders").findOne({ _id: orderId, email });
  if (!order) {
    return NextResponse.json(
      { ok: false, error: "No matching order found for that Order ID and email." },
      { status: 404 }
    );
  }

  if (order.status === "pending" && order.oxapayTrackId) {
    const remote = await inquireOxaPayPayment(order.oxapayTrackId);
    const st = (remote?.status || "").toLowerCase();
    if (
      st === "paid" &&
      (!remote?.orderId || remote.orderId === order._id) &&
      verifyOxaPayPaidAmount(order.amountUsd, remote?.amount)
    ) {
      order = (await fulfillPaidOrder(orderId, remote?.amount)) || order;
    } else if (st === "expired" || st === "failed") {
      await db.collection<OrderDoc>("orders").updateOne({ _id: orderId }, { $set: { status: "expired" } });
      order = { ...order, status: "expired" };
    }
  }

  const passcode =
    order.status === "paid" && order.encryptedPasscode
      ? decryptOrderPasscode(order.encryptedPasscode)
      : null;
  const apiKeySecret =
    order.status === "paid" && order.encryptedApiSecret
      ? decryptOrderPasscode(order.encryptedApiSecret)
      : null;

  return NextResponse.json(
    {
      ok: true,
      orderId: order._id,
      orderType: order.orderType || "new",
      purchaseKind: order.purchaseKind || "package",
      planId: order.planId || null,
      clientId: order.clientId || null,
      status: order.status,
      amountUsd: order.amountUsd,
      bonusUsd: order.bonusUsd ?? 0,
      creditedUsd: order.creditedUsd ?? order.amountUsd,
      selectedOffers: order.selectedOffers,
      payLink: order.oxapayPayUrl || null,
      ...(passcode ? { passcode } : {}),
      ...(apiKeySecret ? { apiKeySecret } : {}),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
