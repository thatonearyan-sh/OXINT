import crypto from "node:crypto";
import { generateRandomPasscode } from "./access-control.ts";
import { getMongoDb } from "./mongo.ts";
import {
  type ApiUnlimitedPlanId,
  computeTopupBonus,
  FREE_TIER_OFFERS,
  getApiUnlimitedPlan,
  getPackagePlan,
  getTimePassPlan,
  type OfferId,
  type PackagePlanId,
  type TimePassPlanId,
  sanitizeOffers,
} from "./offers.ts";
import {
  decryptOrderPasscode,
  fulfillPaidOrder,
  hashClaimToken,
  type OrderDoc,
  type PurchaseKind,
} from "./oxapay.ts";

export interface VoucherDoc {
  _id: string;
  codeDigest: string;
  codePreview: string;
  purchaseKind: PurchaseKind;
  planId?: string;
  amountUsd: number;
  creditedUsd: number;
  selectedOffers: OfferId[];
  benefitLabel: string;
  note?: string;
  status: "active" | "redeemed" | "revoked" | "expired" | "redeeming";
  redeemedByKeyId?: string;
  redeemedByClientId?: string;
  redeemedOrderId?: string;
  redeemedAt?: Date;
  expiresAt?: Date | null;
  createdAt: Date;
}

export function normalizeVoucherCode(raw: string): string {
  const compact = (raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (compact.length === 15 && compact.startsWith("OXV")) {
    return `${compact.slice(0, 3)}-${compact.slice(3, 7)}-${compact.slice(7, 11)}-${compact.slice(11, 15)}`;
  }
  return (raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 32);
}

export function makeVoucherCodePreview(raw: string): string {
  const clean = normalizeVoucherCode(raw);
  const parts = clean.split("-").filter(Boolean);
  if (parts.length >= 4) {
    return `${parts[0]}-${parts[1]}-••••-${parts[parts.length - 1]}`;
  }
  if (clean.length <= 8) return "OXV-••••";
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function digestVoucherCode(raw: string): string {
  const salt = (process.env.KEY_DIGEST_SALT || process.env.SESSION_SECRET || "oxint-key-salt-v1").trim();
  const normalized = normalizeVoucherCode(raw);
  return crypto.createHmac("sha256", salt).update(`voucher:${normalized}`).digest("hex");
}

export interface VoucherBenefitResolution {
  ok: true;
  purchaseKind: PurchaseKind;
  planId?: string;
  amountUsd: number;
  bonusUsd: number;
  creditedUsd: number;
  selectedOffers: OfferId[];
  benefitLabel: string;
}

export function resolveVoucherBenefit(params: {
  purchaseKind: PurchaseKind;
  planId?: string;
  customAmountUsd?: number;
  selectedOffers?: OfferId[];
}): VoucherBenefitResolution | { ok: false; error: string } {
  if (params.purchaseKind === "package") {
    const pkg = getPackagePlan((params.planId || "core_9") as PackagePlanId);
    if (!pkg) return { ok: false, error: "Invalid package plan ID." };
    return {
      ok: true,
      purchaseKind: "package",
      planId: pkg.id,
      amountUsd: pkg.priceUsd,
      bonusUsd: 0,
      creditedUsd: pkg.includedCreditsUsd,
      selectedOffers: [...pkg.offers],
      benefitLabel: `${pkg.name} ($${pkg.priceUsd})`,
    };
  }

  if (params.purchaseKind === "pass") {
    const pass = getTimePassPlan((params.planId || "pass_monthly") as TimePassPlanId);
    if (!pass) return { ok: false, error: "Invalid pass plan ID." };
    return {
      ok: true,
      purchaseKind: "pass",
      planId: pass.id,
      amountUsd: pass.priceUsd,
      bonusUsd: 0,
      creditedUsd: pass.bonusCreditsUsd,
      selectedOffers: [...pass.offers],
      benefitLabel: `${pass.name} ($${pass.priceUsd})`,
    };
  }

  if (params.purchaseKind === "api_unlimited") {
    const api = getApiUnlimitedPlan((params.planId || "api_1m") as ApiUnlimitedPlanId);
    if (!api) return { ok: false, error: "Invalid API Unlimited plan ID." };
    const offers = sanitizeOffers(params.selectedOffers);
    return {
      ok: true,
      purchaseKind: "api_unlimited",
      planId: api.id,
      amountUsd: api.priceUsd,
      bonusUsd: 0,
      creditedUsd: 0,
      selectedOffers: offers.length > 0 ? offers : [...FREE_TIER_OFFERS],
      benefitLabel: `${api.name} ($${api.priceUsd})`,
    };
  }

  const usd = Math.round(Number(params.customAmountUsd || 0) * 100) / 100;
  if (!Number.isFinite(usd) || usd < 1 || usd > 2000) {
    return { ok: false, error: "Credit voucher amount must be between $1 and $2000." };
  }
  const bonus = computeTopupBonus(usd);
  return {
    ok: true,
    purchaseKind: "topup",
    amountUsd: usd,
    bonusUsd: bonus.bonusUsd,
    creditedUsd: bonus.totalCreditedUsd,
    selectedOffers: [...FREE_TIER_OFFERS],
    benefitLabel: bonus.bonusUsd > 0 ? `$${usd.toFixed(2)} Top-Up (+$${bonus.bonusUsd.toFixed(2)} bonus)` : `$${usd.toFixed(2)} Wallet Credit`,
  };
}

export async function mintVoucherCode(params: {
  purchaseKind: PurchaseKind;
  planId?: string;
  customAmountUsd?: number;
  selectedOffers?: OfferId[];
  note?: string;
  validDays?: number;
}): Promise<{ voucher: VoucherDoc; code: string }> {
  const db = await getMongoDb();
  if (!db) throw new Error("Database unavailable.");

  const benefit = resolveVoucherBenefit(params);
  if (!benefit.ok) {
    throw new Error(benefit.error);
  }

  const code = generateRandomPasscode("OXV");
  const now = new Date();
  const days = typeof params.validDays === "number" && params.validDays > 0 ? Math.min(3650, Math.floor(params.validDays)) : null;
  const expiresAt = days ? new Date(now.getTime() + days * 86_400_000) : null;

  const doc: VoucherDoc = {
    _id: `vc_${crypto.randomBytes(6).toString("hex")}`,
    codeDigest: digestVoucherCode(code),
    codePreview: makeVoucherCodePreview(code),
    purchaseKind: benefit.purchaseKind,
    ...(benefit.planId ? { planId: benefit.planId } : {}),
    amountUsd: benefit.amountUsd,
    creditedUsd: benefit.creditedUsd,
    selectedOffers: benefit.selectedOffers,
    benefitLabel: benefit.benefitLabel,
    ...(params.note?.trim() ? { note: params.note.trim().slice(0, 120) } : {}),
    status: "active",
    expiresAt,
    createdAt: now,
  };

  await db.collection<VoucherDoc>("vouchers").insertOne(doc);
  return { voucher: doc, code };
}

export async function listVouchers(limit = 40): Promise<Omit<VoucherDoc, "codeDigest">[]> {
  const db = await getMongoDb();
  if (!db) return [];
  const rows = await db
    .collection<VoucherDoc>("vouchers")
    .find({})
    .sort({ createdAt: -1 })
    .limit(limit)
    .project<Omit<VoucherDoc, "codeDigest">>({ codeDigest: 0 })
    .toArray();
  return rows;
}

export async function revokeVoucher(voucherId: string): Promise<boolean> {
  const db = await getMongoDb();
  if (!db) return false;
  const res = await db.collection<VoucherDoc>("vouchers").updateOne(
    { _id: voucherId, status: "active" },
    { $set: { status: "revoked" } }
  );
  return res.modifiedCount > 0;
}

export type RedeemVoucherOutcome =
  | {
      ok: true;
      orderId: string;
      orderType: "new" | "upgrade";
      purchaseKind: PurchaseKind;
      planId?: string;
      amountUsd: number;
      bonusUsd: number;
      creditedUsd: number;
      selectedOffers: OfferId[];
      clientId?: string;
      passcode?: string;
      apiKeySecret?: string;
      benefitLabel: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export async function redeemVoucherCode(params: {
  code: string;
  sessionKeyId?: string;
  sessionClientId?: string;
  fullName?: string;
  email?: string;
  apiKeyName?: string;
  referralCode?: string;
}): Promise<RedeemVoucherOutcome> {
  const db = await getMongoDb();
  if (!db) return { ok: false, status: 503, error: "Order database unavailable." };

  const cleanCode = normalizeVoucherCode(params.code);
  if (cleanCode.length < 8) {
    return { ok: false, status: 400, error: "Enter a valid voucher code (e.g. OXV-XXXX-XXXX-XXXX)." };
  }

  const codeDigest = digestVoucherCode(cleanCode);
  const vouchersCol = db.collection<VoucherDoc>("vouchers");
  const now = new Date();

  const claimed = await vouchersCol.findOneAndUpdate(
    { codeDigest, status: "active" },
    { $set: { status: "redeeming" } },
    { returnDocument: "after" }
  );

  if (!claimed) {
    const existing = await vouchersCol.findOne({ codeDigest }, { projection: { status: 1 } });
    if (existing?.status === "redeemed") {
      return { ok: false, status: 409, error: "This voucher code has already been redeemed." };
    }
    if (existing?.status === "revoked") {
      return { ok: false, status: 410, error: "This voucher code has been revoked." };
    }
    if (existing?.status === "expired") {
      return { ok: false, status: 410, error: "This voucher code has expired." };
    }
    return { ok: false, status: 404, error: "Invalid voucher code. Check characters and try again." };
  }

  if (claimed.expiresAt && claimed.expiresAt.getTime() <= now.getTime()) {
    await vouchersCol.updateOne({ _id: claimed._id }, { $set: { status: "expired" } });
    return { ok: false, status: 410, error: "This voucher code has expired." };
  }

  try {
    const orderId = `OXV${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
    const isUpgrade = Boolean(params.sessionKeyId);
    const benefit = resolveVoucherBenefit({
      purchaseKind: claimed.purchaseKind,
      planId: claimed.planId,
      customAmountUsd: claimed.amountUsd,
      selectedOffers: claimed.selectedOffers,
    });
    const bonusUsd = benefit.ok ? benefit.bonusUsd : 0;

    const orderDoc: OrderDoc = {
      _id: orderId,
      orderType: isUpgrade ? "upgrade" : "new",
      purchaseKind: claimed.purchaseKind,
      ...(claimed.planId ? { planId: claimed.planId } : {}),
      ...(params.apiKeyName ? { apiKeyName: params.apiKeyName.slice(0, 48) } : {}),
      ...(isUpgrade ? { targetKeyId: params.sessionKeyId, clientId: params.sessionClientId } : {}),
      ...(params.fullName ? { fullName: params.fullName.trim().slice(0, 80) } : {}),
      email: params.email || "voucher@oxint.in",
      amountUsd: claimed.amountUsd,
      ...(claimed.purchaseKind === "topup" ? { topupUsd: claimed.amountUsd } : {}),
      bonusUsd,
      creditedUsd: claimed.creditedUsd,
      selectedOffers: claimed.selectedOffers,
      status: "pending",
      claimTokenDigest: hashClaimToken(crypto.randomBytes(16).toString("hex")),
      ...(params.referralCode ? { referralCode: params.referralCode } : {}),
      createdAt: now,
    };

    await db.collection<OrderDoc>("orders").insertOne(orderDoc);
    const fulfilled = await fulfillPaidOrder(orderId, claimed.amountUsd);
    if (!fulfilled || fulfilled.status !== "paid") {
      await vouchersCol.updateOne({ _id: claimed._id }, { $set: { status: "active" } });
      return { ok: false, status: 500, error: "Could not fulfill voucher benefit. Code restored." };
    }

    await vouchersCol.updateOne(
      { _id: claimed._id },
      {
        $set: {
          status: "redeemed",
          redeemedAt: new Date(),
          redeemedOrderId: orderId,
          redeemedByKeyId: fulfilled.keyId,
          redeemedByClientId: fulfilled.clientId,
        },
      }
    );

    const passcode = fulfilled.encryptedPasscode ? decryptOrderPasscode(fulfilled.encryptedPasscode) || undefined : undefined;
    const apiKeySecret = fulfilled.encryptedApiSecret
      ? decryptOrderPasscode(fulfilled.encryptedApiSecret) || undefined
      : undefined;

    return {
      ok: true,
      orderId,
      orderType: isUpgrade ? "upgrade" : "new",
      purchaseKind: claimed.purchaseKind,
      planId: claimed.planId,
      amountUsd: claimed.amountUsd,
      bonusUsd,
      creditedUsd: claimed.creditedUsd,
      selectedOffers: claimed.selectedOffers,
      clientId: fulfilled.clientId,
      passcode,
      apiKeySecret,
      benefitLabel: claimed.benefitLabel,
    };
  } catch {
    await vouchersCol.updateOne({ _id: claimed._id, status: "redeeming" }, { $set: { status: "active" } });
    return { ok: false, status: 500, error: "Voucher fulfillment failed. Please retry." };
  }
}
