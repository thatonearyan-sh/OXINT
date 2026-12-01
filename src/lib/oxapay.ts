import crypto from "node:crypto";
import { createAccessKeyRecord, type AccessKeyDoc } from "./access-control.ts";
import { mintApiKey } from "./api-keys.ts";
import { getSigningSecret } from "./auth.ts";
import { hasResendConfigured, sendOrderReceiptEmail } from "./email.ts";
import { getMongoDb } from "./mongo.ts";
import {
  type ApiUnlimitedPlanId,
  computeTopupBonus,
  FREE_TIER_OFFERS,
  getApiUnlimitedPlan,
  getPackagePlan,
  getTimePassPlan,
  type PackagePlanId,
  type TimePassPlanId,
  sanitizeOffers,
  type OfferId,
} from "./offers.ts";

export type PurchaseKind = "package" | "pass" | "topup" | "api_unlimited" | "custom_offers";

export interface OrderDoc {
  _id: string;
  orderType?: "new" | "upgrade";
  purchaseKind?: PurchaseKind;
  planId?: string;
  apiKeyName?: string;
  targetKeyId?: string;
  clientId?: string;
  fullName?: string;
  email: string;
  amountUsd: number;
  topupUsd?: number;
  bonusUsd?: number;
  creditedUsd?: number;
  selectedOffers: OfferId[];
  status: "pending" | "paid" | "expired" | "failed";
  claimTokenDigest: string;
  referralCode?: string;
  oxapayTrackId?: string;
  oxapayPayUrl?: string;
  keyId?: string;
  apiKeyId?: string;
  encryptedPasscode?: string;
  encryptedApiSecret?: string;
  paidAmountUsd?: number;
  emailSentAt?: Date;
  createdAt: Date;
  paidAt?: Date;
}

export function getOxaPayMerchantKey(): string {
  return (process.env.OXAPAY_MERCHANT_API_KEY || "").trim();
}

export function hashClaimToken(token: string): string {
  return crypto.createHash("sha256").update(`oxint-claim:${token}`).digest("hex");
}

function getAesKey(): Buffer {
  return crypto.createHash("sha256").update(`oxint-order-aes:${getSigningSecret()}`).digest();
}

export function encryptOrderPasscode(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getAesKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

export function decryptOrderPasscode(payload: string): string | null {
  const parts = payload.split(".");
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const data = Buffer.from(parts[2], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getAesKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function verifyOxaPayHmac(rawBody: string, hmacHeader: string | null | undefined, merchantKey: string): boolean {
  if (!hmacHeader || !merchantKey) return false;
  const computed = crypto.createHmac("sha512", merchantKey).update(rawBody, "utf8").digest("hex").toLowerCase();
  const actual = hmacHeader.trim().toLowerCase();
  const a = Buffer.from(computed);
  const b = Buffer.from(actual);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Reject any tampered/underpaid OxaPay amount claims beyond the configured 5% coverage tolerance. */
export function verifyOxaPayPaidAmount(expectedAmountUsd: number, reportedAmount: unknown): boolean {
  if (!Number.isFinite(expectedAmountUsd) || expectedAmountUsd <= 0) return false;
  if (reportedAmount === undefined || reportedAmount === null || reportedAmount === "") {
    return true;
  }
  const num = Number(reportedAmount);
  if (!Number.isFinite(num)) return false;
  return num + 0.01 >= expectedAmountUsd * 0.95;
}

/** Create an OxaPay API v1 invoice with 5% underpayment coverage and payer-covered fees. */
export async function createOxaPayInvoice(params: {
  amountUsd: number;
  orderId: string;
  callbackUrl: string;
  returnUrl: string;
  email?: string;
  description: string;
}): Promise<{ trackId: string; payLink: string }> {
  const merchant = getOxaPayMerchantKey();
  if (!merchant) {
    throw new Error("Crypto settlement service is unavailable.");
  }

  const res = await fetch("https://api.oxapay.com/v1/payment/invoice", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      merchant_api_key: merchant,
    },
    body: JSON.stringify({
      amount: Math.round(params.amountUsd * 100) / 100,
      currency: "USD",
      lifetime: 45,
      fee_paid_by_payer: 1,
      under_paid_coverage: 5,
      callback_url: params.callbackUrl,
      return_url: params.returnUrl,
      description: params.description,
      order_id: params.orderId,
      ...(params.email ? { email: params.email } : {}),
    }),
    signal: AbortSignal.timeout(12_000),
  });

  const json = (await res.json()) as {
    status?: number;
    result?: number;
    message?: string;
    track_id?: string | number;
    payment_url?: string;
    data?: {
      track_id?: string | number;
      payment_url?: string;
    };
  };

  const trackId = json.data?.track_id ?? json.track_id;
  const payUrl = json.data?.payment_url ?? json.payment_url;
  const okStatus = json.status === 200 || json.status === 100 || json.result === 100 || json.result === 200;

  if (!res.ok || !okStatus || !trackId || !payUrl) {
    throw new Error(json.message || "OxaPay invoice creation failed.");
  }

  return {
    trackId: String(trackId),
    payLink: String(payUrl),
  };
}

export async function inquireOxaPayPayment(
  trackId: string
): Promise<{ status: string; amount?: number; orderId?: string } | null> {
  const merchant = getOxaPayMerchantKey();
  if (!merchant || !trackId) return null;
  try {
    const res = await fetch(`https://api.oxapay.com/v1/payment/${encodeURIComponent(trackId)}`, {
      method: "GET",
      headers: {
        merchant_api_key: merchant,
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      status?: number;
      result?: number;
      data?: { status?: string; amount?: number | string; order_id?: string };
    };
    const data = json.data;
    if (!data?.status) return null;
    const amountNum = data.amount !== undefined ? Number(data.amount) : undefined;
    return {
      status: String(data.status),
      ...(amountNum !== undefined && Number.isFinite(amountNum) ? { amount: amountNum } : {}),
      ...(data.order_id ? { orderId: String(data.order_id) } : {}),
    };
  } catch {
    return null;
  }
}

/** Atomically mark an order paid once and provision Package, Time Pass, Top-Up, Custom Modules, or Unlimited API Key. */
export async function fulfillPaidOrder(orderId: string, paidAmountUsd?: number): Promise<OrderDoc | null> {
  const db = await getMongoDb();
  if (!db) return null;
  const orders = db.collection<OrderDoc>("orders");

  const claimed = await orders.findOneAndUpdate(
    { _id: orderId, status: "pending" },
    {
      $set: {
        status: "paid",
        paidAt: new Date(),
        ...(typeof paidAmountUsd === "number" && Number.isFinite(paidAmountUsd)
          ? { paidAmountUsd }
          : {}),
      },
    },
    { returnDocument: "after" }
  );

  if (!claimed) {
    return orders.findOne({ _id: orderId });
  }

  const keysCol = db.collection<AccessKeyDoc>("access_keys");
  const now = new Date();
  const kind: PurchaseKind = claimed.purchaseKind || "custom_offers";

  // Helper to apply upgrades onto an existing key doc cleanly without losing owned limits/perks
  const upgradeTargetAccount = async (targetId: string) => {
    const existing = await keysCol.findOne({ _id: targetId });
    if (!existing) return null;

    const existingOffers = sanitizeOffers(existing.allowedOffers);
    const mergedOffers = sanitizeOffers([...existingOffers, ...claimed.selectedOffers]);

    if (kind === "package") {
      const pkg = getPackagePlan(claimed.planId as PackagePlanId);
      const addUsd = pkg ? pkg.includedCreditsUsd : claimed.creditedUsd ?? 0;
      await keysCol.updateOne(
        { _id: targetId },
        [
          {
            $set: {
              allowedOffers: { $setUnion: [{ $ifNull: ["$allowedOffers", []] }, mergedOffers] },
              creditsUsd: {
                $cond: [
                  { $eq: ["$creditsUsd", null] },
                  null,
                  { $round: [{ $add: [{ $ifNull: ["$creditsUsd", 0] }, addUsd] }, 4] },
                ],
              },
              planTier: pkg?.id || "$planTier",
              dailyFreeLimit: {
                $max: [{ $ifNull: ["$dailyFreeLimit", 5] }, pkg?.dailyFreeLimit ?? 10],
              },
              maxSessions: { $max: [{ $ifNull: ["$maxSessions", 2] }, pkg?.maxSessions ?? 2] },
              maxQueryLimit: { $max: [{ $ifNull: ["$maxQueryLimit", 100] }, pkg?.maxQueryLimit ?? 500] },
              maxBatchSize: 25,
              active: true,
            },
          },
        ]
      );
      return existing;
    }

    if (kind === "pass") {
      const pass = getTimePassPlan(claimed.planId as TimePassPlanId);
      if (!pass) return existing;
      const baseTime =
        existing.passExpiresAt && existing.passExpiresAt.getTime() > now.getTime()
          ? existing.passExpiresAt.getTime()
          : now.getTime();
      const nextExpiresAt =
        pass.durationDays === null ? null : new Date(baseTime + pass.durationDays * 86_400_000);
      const isCurrentlyLifetime = existing.passType === "lifetime";

      await keysCol.updateOne(
        { _id: targetId },
        [
          {
            $set: {
              allowedOffers: { $setUnion: [{ $ifNull: ["$allowedOffers", []] }, pass.offers] },
              creditsUsd: {
                $cond: [
                  { $eq: ["$creditsUsd", null] },
                  null,
                  { $round: [{ $add: [{ $ifNull: ["$creditsUsd", 0] }, pass.bonusCreditsUsd] }, 4] },
                ],
              },
              planTier: pass.id,
              passType: isCurrentlyLifetime ? "lifetime" : pass.passType,
              passExpiresAt: isCurrentlyLifetime ? null : nextExpiresAt,
              passDailyLimit: {
                $max: [{ $ifNull: ["$passDailyLimit", 0] }, pass.dailyFairUseLimit],
              },
              maxSessions: { $max: [{ $ifNull: ["$maxSessions", 2] }, pass.maxSessions] },
              maxQueryLimit: { $max: [{ $ifNull: ["$maxQueryLimit", 100] }, pass.maxQueryLimit] },
              maxBatchSize: { $max: [{ $ifNull: ["$maxBatchSize", 1] }, pass.maxBatchSize] },
              freeApiKeySlots: {
                $add: [{ $ifNull: ["$freeApiKeySlots", 0] }, pass.freeApiKeySlots],
              },
              active: true,
            },
          },
        ]
      );
      return existing;
    }

    if (kind === "topup") {
      const topupBase = claimed.topupUsd ?? claimed.amountUsd;
      const bonus = computeTopupBonus(topupBase);
      await keysCol.updateOne(
        { _id: targetId },
        [
          {
            $set: {
              creditsUsd: {
                $cond: [
                  { $eq: ["$creditsUsd", null] },
                  null,
                  { $round: [{ $add: [{ $ifNull: ["$creditsUsd", 0] }, bonus.totalCreditedUsd] }, 4] },
                ],
              },
              active: true,
            },
          },
        ]
      );
      return existing;
    }

    // custom_offers upgrade
    const topupBase = claimed.topupUsd ?? 0;
    const bonus = topupBase >= 5 ? computeTopupBonus(topupBase) : { totalCreditedUsd: topupBase };
    const creditAdd =
      claimed.creditedUsd !== undefined ? claimed.creditedUsd : bonus.totalCreditedUsd + claimed.amountUsd;
    await keysCol.updateOne(
      { _id: targetId },
      [
        {
          $set: {
            allowedOffers: { $setUnion: [{ $ifNull: ["$allowedOffers", []] }, mergedOffers] },
            creditsUsd: {
              $cond: [
                { $eq: ["$creditsUsd", null] },
                null,
                { $round: [{ $add: [{ $ifNull: ["$creditsUsd", 0] }, creditAdd] }, 4] },
              ],
            },
            maxBatchSize: 25,
            active: true,
          },
        },
      ]
    );
    return existing;
  };

  // Unlimited API Key purchase (either bound to existing targetKeyId or provisions a starter client account too!)
  if (kind === "api_unlimited") {
    const apiPlan = getApiUnlimitedPlan(claimed.planId as ApiUnlimitedPlanId);
    const expiresAt = apiPlan ? new Date(now.getTime() + apiPlan.durationDays * 86_400_000) : null;

    let ownerKeyId = claimed.targetKeyId || "";
    let clientId = claimed.clientId || "";
    let encryptedPasscode: string | undefined;

    if (!ownerKeyId) {
      const createdAcct = await createAccessKeyRecord({
        fullName: claimed.fullName || claimed.email || `API Client ${orderId}`,
        email: claimed.email,
        label: claimed.fullName || claimed.email || `API ${orderId}`,
        allowedOffers: [...FREE_TIER_OFFERS],
        maxSessions: 2,
        creditsUsd: 0,
        planTier: "free",
        passType: "none",
        maxQueryLimit: 100,
        maxBatchSize: 1,
        source: "oxapay",
        buyerEmail: claimed.email,
      });
      ownerKeyId = createdAcct.key._id;
      clientId = createdAcct.key.clientId || "";
      encryptedPasscode = encryptOrderPasscode(createdAcct.passcode);
    }

    const minted = await mintApiKey({
      ownerKeyId,
      clientId: clientId || "CLIENT",
      name: claimed.apiKeyName || apiPlan?.name || `Unlimited API ${orderId}`,
      keyType: "unlimited",
      allowedOffers: claimed.selectedOffers.length > 0 ? claimed.selectedOffers : [...FREE_TIER_OFFERS],
      planDurationId: apiPlan?.id ?? "api_1m",
      expiresAt,
      chargeAccountFee: false,
    });

    const encryptedApiSecret = encryptOrderPasscode(minted.secret);
    const finalized = await orders.findOneAndUpdate(
      { _id: orderId },
      {
        $set: {
          keyId: ownerKeyId,
          clientId,
          apiKeyId: minted.apiKey.id,
          encryptedApiSecret,
          ...(encryptedPasscode ? { encryptedPasscode } : {}),
        },
      },
      { returnDocument: "after" }
    );

    if (hasResendConfigured() && claimed.email) {
      const claimEmail = await orders.findOneAndUpdate(
        { _id: orderId, emailSentAt: { $exists: false } },
        { $set: { emailSentAt: new Date() } }
      );
      if (claimEmail) {
        await sendOrderReceiptEmail({
          to: claimed.email,
          fullName: claimed.fullName,
          orderId,
          purchaseKind: kind,
          planId: claimed.planId,
          amountUsd: claimed.amountUsd,
          clientId,
          passcode: encryptedPasscode ? decryptOrderPasscode(encryptedPasscode) : null,
          apiKeySecret: minted.secret,
        }).catch(() => undefined);
      }
    }

    return finalized || claimed;
  }

  // Existing account upgrade (package, pass, topup, custom_offers)
  if (claimed.orderType === "upgrade" && claimed.targetKeyId) {
    const updatedTarget = await upgradeTargetAccount(claimed.targetKeyId);
    const resolvedClientId = updatedTarget?.clientId || claimed.clientId;
    const finalized = await orders.findOneAndUpdate(
      { _id: orderId },
      { $set: { keyId: claimed.targetKeyId, clientId: resolvedClientId } },
      { returnDocument: "after" }
    );

    const targetEmail = claimed.email || updatedTarget?.email || updatedTarget?.buyerEmail;
    if (hasResendConfigured() && targetEmail) {
      const claimEmail = await orders.findOneAndUpdate(
        { _id: orderId, emailSentAt: { $exists: false } },
        { $set: { emailSentAt: new Date() } }
      );
      if (claimEmail) {
        await sendOrderReceiptEmail({
          to: targetEmail,
          fullName: claimed.fullName || updatedTarget?.fullName,
          orderId,
          purchaseKind: kind,
          planId: claimed.planId,
          amountUsd: claimed.amountUsd,
          creditedUsd: claimed.creditedUsd,
          clientId: resolvedClientId,
        }).catch(() => undefined);
      }
    }

    return finalized || claimed;
  }

  // Brand-new account creation from Checkout
  let offersToGrant = claimed.selectedOffers;
  let initialCredits = claimed.amountUsd;
  let maxSessions = 2;
  let dailyFreeLimit: number | null = null;
  let planTier = "custom";
  let passType: AccessKeyDoc["passType"] = "none";
  let passExpiresAt: Date | null = null;
  let passDailyLimit: number | null = null;
  let maxQueryLimit = 10000;
  let maxBatchSize = 25;
  let freeApiKeySlots = 0;

  if (kind === "package") {
    const pkg = getPackagePlan(claimed.planId as PackagePlanId);
    if (pkg) {
      offersToGrant = pkg.offers;
      initialCredits = pkg.includedCreditsUsd;
      maxSessions = pkg.maxSessions;
      dailyFreeLimit = pkg.dailyFreeLimit;
      planTier = pkg.id;
      maxQueryLimit = pkg.maxQueryLimit;
    }
  } else if (kind === "pass") {
    const pass = getTimePassPlan(claimed.planId as TimePassPlanId);
    if (pass) {
      offersToGrant = pass.offers;
      initialCredits = pass.bonusCreditsUsd;
      maxSessions = pass.maxSessions;
      planTier = pass.id;
      passType = pass.passType;
      passExpiresAt = pass.durationDays === null ? null : new Date(now.getTime() + pass.durationDays * 86_400_000);
      passDailyLimit = pass.dailyFairUseLimit;
      maxQueryLimit = pass.maxQueryLimit;
      maxBatchSize = pass.maxBatchSize;
      freeApiKeySlots = pass.freeApiKeySlots;
    }
  } else if (kind === "topup") {
    const bonus = computeTopupBonus(claimed.amountUsd);
    initialCredits = bonus.totalCreditedUsd;
    offersToGrant = [...FREE_TIER_OFFERS];
    maxQueryLimit = 500;
  } else {
    const topupBase = claimed.topupUsd ?? 0;
    const bonus = topupBase >= 5 ? computeTopupBonus(topupBase) : { totalCreditedUsd: topupBase };
    initialCredits = claimed.amountUsd + (bonus.totalCreditedUsd - topupBase);
  }

  const created = await createAccessKeyRecord({
    fullName: claimed.fullName || claimed.email || `Client ${orderId}`,
    email: claimed.email,
    label: claimed.fullName || claimed.email || `Order ${orderId}`,
    allowedOffers: offersToGrant,
    maxSessions,
    creditsUsd: initialCredits,
    planTier,
    passType,
    passExpiresAt,
    passDailyLimit,
    maxQueryLimit,
    maxBatchSize,
    freeApiKeySlots,
    dailyFreeLimit,
    source: "oxapay",
    ...(claimed.referralCode ? { referralCode: claimed.referralCode } : {}),
    buyerEmail: claimed.email,
  });

  const encryptedPasscode = encryptOrderPasscode(created.passcode);
  const finalized = await orders.findOneAndUpdate(
    { _id: orderId },
    {
      $set: {
        keyId: created.key._id,
        clientId: created.key.clientId,
        encryptedPasscode,
      },
    },
    { returnDocument: "after" }
  );

  if (hasResendConfigured() && claimed.email) {
    const claimEmail = await orders.findOneAndUpdate(
      { _id: orderId, emailSentAt: { $exists: false } },
      { $set: { emailSentAt: new Date() } }
    );
    if (claimEmail) {
      await sendOrderReceiptEmail({
        to: claimed.email,
        fullName: claimed.fullName,
        orderId,
        purchaseKind: kind,
        planId: claimed.planId,
        amountUsd: claimed.amountUsd,
        creditedUsd: initialCredits,
        clientId: created.key.clientId,
        passcode: created.passcode,
      }).catch(() => undefined);
    }
  }

  return finalized || claimed;
}
