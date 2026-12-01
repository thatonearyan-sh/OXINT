import { NextRequest, NextResponse } from "next/server";
import { getMongoDb } from "@/lib/mongo";
import {
  decryptOrderPasscode,
  fulfillPaidOrder,
  hashClaimToken,
  inquireOxaPayPayment,
  verifyOxaPayPaidAmount,
  type OrderDoc,
} from "@/lib/oxapay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const orderId = (req.nextUrl.searchParams.get("orderId") || "").trim();
  const claimToken = (req.nextUrl.searchParams.get("claimToken") || "").trim();

  if (!orderId || !claimToken) {
    return NextResponse.json({ ok: false, error: "orderId and claimToken required." }, { status: 400 });
  }

  const db = await getMongoDb();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 });
  }

  let order = await db.collection<OrderDoc>("orders").findOne({
    _id: orderId,
    claimTokenDigest: hashClaimToken(claimToken),
  });
  if (!order) {
    return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404 });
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
      orderType: order.orderType || "new",
      purchaseKind: order.purchaseKind || "custom_offers",
      planId: order.planId || null,
      orderId: order._id,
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
