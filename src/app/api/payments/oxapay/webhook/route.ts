import { NextRequest, NextResponse } from "next/server";
import { getMongoDb } from "@/lib/mongo";
import {
  fulfillPaidOrder,
  getOxaPayMerchantKey,
  verifyOxaPayHmac,
  verifyOxaPayPaidAmount,
  type OrderDoc,
} from "@/lib/oxapay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const merchantKey = getOxaPayMerchantKey();
  if (!merchantKey) {
    return new NextResponse("Not configured", { status: 503 });
  }

  const rawBody = await req.text();
  const hmac = req.headers.get("hmac");
  if (!verifyOxaPayHmac(rawBody, hmac, merchantKey)) {
    return new NextResponse("Invalid HMAC", { status: 403 });
  }

  let payload: {
    orderId?: string;
    order_id?: string;
    trackId?: string | number;
    track_id?: string | number;
    status?: string;
    amount?: number | string;
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new NextResponse("Bad JSON", { status: 400 });
  }

  const orderId = String(payload.order_id ?? payload.orderId ?? "").trim();
  const trackId = String(payload.track_id ?? payload.trackId ?? "").trim();
  const status = String(payload.status || "").trim().toLowerCase();

  if (status === "paid" && orderId) {
    const db = await getMongoDb();
    if (!db) {
      return new NextResponse("DB unavailable", { status: 503 });
    }
    const order = await db.collection<OrderDoc>("orders").findOne({ _id: orderId });
    if (!order) {
      return new NextResponse("Order not found", { status: 404 });
    }
    if (order.oxapayTrackId && trackId && order.oxapayTrackId !== trackId) {
      return new NextResponse("Track mismatch", { status: 403 });
    }
    if (!verifyOxaPayPaidAmount(order.amountUsd, payload.amount)) {
      return new NextResponse("Amount mismatch", { status: 400 });
    }
    const paidAmt = payload.amount !== undefined ? Number(payload.amount) : undefined;
    const fulfilled = await fulfillPaidOrder(orderId, Number.isFinite(paidAmt) ? paidAmt : undefined);
    if (!fulfilled || fulfilled.status !== "paid") return new NextResponse("Fulfillment unavailable", { status: 503 });
  }

  return new NextResponse("ok", { status: 200 });
}
