import { NextRequest, NextResponse } from "next/server";
import { resolveSessionFromRequest } from "@/lib/access-control";
import type { OfferId } from "@/lib/offers";
import type { PurchaseKind } from "@/lib/oxapay";
import { listVouchers, mintVoucherCode, revokeVoucher } from "@/lib/vouchers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireRoot(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated || ctx.role !== "root") return null;
  return ctx;
}

export async function GET(req: NextRequest) {
  const ctx = await requireRoot(req);
  if (!ctx) {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const vouchers = await listVouchers(40);
  return NextResponse.json({ ok: true, vouchers }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const ctx = await requireRoot(req);
  if (!ctx) {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  let body: {
    purchaseKind?: PurchaseKind;
    planId?: string;
    customAmountUsd?: number;
    selectedOffers?: OfferId[];
    note?: string;
    validDays?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  try {
    const minted = await mintVoucherCode({
      purchaseKind: body.purchaseKind || "topup",
      planId: body.planId,
      customAmountUsd: body.customAmountUsd,
      selectedOffers: body.selectedOffers,
      note: body.note,
      validDays: body.validDays,
    });
    const { codeDigest: _omit, ...safeVoucher } = minted.voucher;
    void _omit;
    return NextResponse.json({ ok: true, voucher: safeVoucher, code: minted.code }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to mint voucher." },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const ctx = await requireRoot(req);
  if (!ctx) {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
  }

  let body: { voucherId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  if (!body.voucherId) {
    return NextResponse.json({ ok: false, error: "voucherId required." }, { status: 400 });
  }

  const revoked = await revokeVoucher(body.voucherId);
  if (!revoked) {
    return NextResponse.json({ ok: false, error: "Voucher not active or not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
