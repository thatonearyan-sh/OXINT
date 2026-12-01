import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isValidEmail, normalizeEmail, normalizeReferralCode, resolveSessionFromRequest, type AccessKeyDoc } from "@/lib/access-control";
import { checkRateLimit, getClientIp } from "@/lib/auth";
import { verifyHumanSubmission } from "@/lib/captcha";
import { getMongoDb, hasMongoDb } from "@/lib/mongo";
import {
  ALL_OFFER_IDS,
  type ApiUnlimitedPlanId,
  computeOffersTotalUsd,
  computeTopupBonus,
  FREE_TIER_OFFERS,
  getApiUnlimitedPlan,
  getPackagePlan,
  getTimePassPlan,
  MIN_STANDALONE_TOPUP_USD,
  type PackagePlanId,
  sanitizeOffers,
  type TimePassPlanId,
  type OfferId,
} from "@/lib/offers";
import { createOxaPayInvoice, getOxaPayMerchantKey, hashClaimToken, type OrderDoc, type PurchaseKind } from "@/lib/oxapay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(req, { bucket: "oxapay-create", maxRequests: 20, windowMs: 15 * 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many checkout attempts. Retry in ${rl.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  if (!hasMongoDb()) {
    return NextResponse.json({ ok: false, error: "Order database unavailable." }, { status: 503 });
  }
  if (!getOxaPayMerchantKey()) {
    return NextResponse.json(
      { ok: false, error: "Crypto checkout is temporarily unavailable. Please try again shortly." },
      { status: 503 }
    );
  }

  let body: {
    orderType?: "new" | "upgrade";
    purchaseKind?: PurchaseKind;
    planId?: string;
    apiKeyName?: string;
    selectedOffers?: unknown;
    customAmountUsd?: number;
    fullName?: string;
    email?: string;
    referralCode?: string;
    turnstileToken?: string;
    challengeToken?: string;
    challengeAnswer?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  const db = await getMongoDb();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Database connection failed." }, { status: 503 });
  }

  const ctx = await resolveSessionFromRequest(req);
  const purchaseKind: PurchaseKind = body.purchaseKind || "custom_offers";
  const wantsUpgrade = (ctx.authenticated && ctx.role === "key" && ctx.keyId && body.orderType !== "new") || body.orderType === "upgrade";

  let targetKeyDoc: AccessKeyDoc | null = null;
  if (wantsUpgrade) {
    if (!ctx.authenticated || !ctx.keyId || (ctx.role !== "key" && purchaseKind !== "api_unlimited")) {
      return NextResponse.json(
        { ok: false, error: "Sign in with a client account to apply upgrades to an existing account." },
        { status: 401 }
      );
    }
    if (ctx.role === "key" && ctx.keyId) {
      targetKeyDoc = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: ctx.keyId });
      if (!targetKeyDoc || !targetKeyDoc.active) {
        return NextResponse.json({ ok: false, error: "Account not found or inactive." }, { status: 403 });
      }
    }
  }

  // Require Full Name + Email + Turnstile for unauthenticated checkouts
  let fullName = targetKeyDoc?.fullName || targetKeyDoc?.label || ctx.label || "";
  let email = targetKeyDoc?.email || targetKeyDoc?.buyerEmail || ctx.email || "";

  if (!ctx.authenticated) {
    const human = await verifyHumanSubmission({
      turnstileToken: body.turnstileToken,
      expectedAction: "checkout",
      challengeToken: body.challengeToken,
      challengeAnswer: body.challengeAnswer,
      remoteIp: getClientIp(req),
    });
    if (!human.ok) {
      return NextResponse.json(
        { ok: false, code: "CAPTCHA_FAILED", error: human.error || "Complete human verification." },
        { status: 400 }
      );
    }

    fullName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 80) : "";
    email = normalizeEmail(typeof body.email === "string" ? body.email : "");
    if (fullName.length < 2) {
      return NextResponse.json({ ok: false, error: "Full Name is required." }, { status: 400 });
    }
    if (!isValidEmail(email)) {
      return NextResponse.json({ ok: false, error: "Valid Email is required." }, { status: 400 });
    }
  }

  // Strictly compute pricing server-side from verified plan/package catalog (zero client price trust)
  let amountUsd = 0;
  let offers: OfferId[] = sanitizeOffers(body.selectedOffers);
  let topupUsd =
    typeof body.customAmountUsd === "number" && Number.isFinite(body.customAmountUsd)
      ? Math.round(Math.max(0, Math.min(5000, body.customAmountUsd)) * 100) / 100
      : 0;
  let bonusUsd = 0;
  let creditedUsd = 0;
  let description = "OXINT Plan";

  if (purchaseKind === "package") {
    const pkg = getPackagePlan(body.planId as PackagePlanId);
    if (!pkg) {
      return NextResponse.json({ ok: false, error: "Invalid package plan." }, { status: 400 });
    }
    amountUsd = pkg.priceUsd;
    offers = pkg.offers;
    creditedUsd = pkg.includedCreditsUsd;
    description = `OXINT ${pkg.name} ($${pkg.priceUsd})`;
  } else if (purchaseKind === "pass") {
    const pass = getTimePassPlan(body.planId as TimePassPlanId);
    if (!pass) {
      return NextResponse.json({ ok: false, error: "Invalid unlimited pass." }, { status: 400 });
    }
    amountUsd = pass.priceUsd;
    offers = pass.offers;
    creditedUsd = pass.bonusCreditsUsd;
    description = `OXINT ${pass.name} ($${pass.priceUsd})`;
  } else if (purchaseKind === "topup") {
    if (topupUsd < MIN_STANDALONE_TOPUP_USD) {
      return NextResponse.json(
        { ok: false, error: `Minimum standalone credit top-up is $${MIN_STANDALONE_TOPUP_USD.toFixed(2)}.` },
        { status: 400 }
      );
    }
    const bonus = computeTopupBonus(topupUsd);
    amountUsd = bonus.depositUsd;
    bonusUsd = bonus.bonusUsd;
    creditedUsd = bonus.totalCreditedUsd;
    offers = targetKeyDoc ? targetKeyDoc.allowedOffers : [...FREE_TIER_OFFERS];
    description = `OXINT Top-Up $${amountUsd.toFixed(2)} (+$${bonusUsd.toFixed(2)} bonus)`;
  } else if (purchaseKind === "api_unlimited") {
    const apiPlan = getApiUnlimitedPlan(body.planId as ApiUnlimitedPlanId);
    if (!apiPlan) {
      return NextResponse.json({ ok: false, error: "Select an Unlimited API duration." }, { status: 400 });
    }
    if (offers.length === 0) offers = [...ALL_OFFER_IDS];
    amountUsd = apiPlan.priceUsd;
    description = `OXINT ${apiPlan.name} ($${apiPlan.priceUsd})`;
  } else {
    // custom_offers
    if (targetKeyDoc) {
      const owned = new Set(targetKeyDoc.allowedOffers);
      offers = offers.filter((id) => !owned.has(id));
      if (offers.length === 0 && topupUsd < MIN_STANDALONE_TOPUP_USD) {
        return NextResponse.json(
          { ok: false, error: `Select new modules to unlock or add at least $${MIN_STANDALONE_TOPUP_USD} top-up.` },
          { status: 400 }
        );
      }
    } else if (offers.length === 0) {
      return NextResponse.json({ ok: false, error: "Select at least one feature checkbox." }, { status: 400 });
    }
    const bonus = topupUsd >= 5 ? computeTopupBonus(topupUsd) : { bonusUsd: 0, totalCreditedUsd: topupUsd };
    bonusUsd = bonus.bonusUsd;
    amountUsd = Math.max(1, computeOffersTotalUsd(offers, topupUsd));
    creditedUsd = amountUsd + bonusUsd;
    description = `OXINT Custom Plan (${offers.length} modules)`;
  }

  const orderId = `OX${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
  const claimToken = crypto.randomBytes(16).toString("hex");
  const origin = req.nextUrl.origin;

  try {
    const invoice = await createOxaPayInvoice({
      amountUsd,
      orderId,
      callbackUrl: `${origin}/api/payments/oxapay/webhook`,
      returnUrl: `${origin}/checkout?orderId=${encodeURIComponent(orderId)}&claimToken=${encodeURIComponent(claimToken)}`,
      email: email || undefined,
      description,
    });

    const refCode = normalizeReferralCode(typeof body.referralCode === "string" ? body.referralCode : undefined);
    const doc: OrderDoc = {
      _id: orderId,
      orderType: targetKeyDoc ? "upgrade" : "new",
      purchaseKind,
      ...(body.planId ? { planId: body.planId } : {}),
      ...(typeof body.apiKeyName === "string" && body.apiKeyName.trim()
        ? { apiKeyName: body.apiKeyName.trim().slice(0, 60) }
        : {}),
      ...(targetKeyDoc ? { targetKeyId: targetKeyDoc._id, clientId: targetKeyDoc.clientId } : {}),
      ...(refCode ? { referralCode: refCode } : {}),
      fullName,
      email,
      amountUsd,
      topupUsd,
      bonusUsd,
      creditedUsd,
      selectedOffers: offers,
      status: "pending",
      claimTokenDigest: hashClaimToken(claimToken),
      oxapayTrackId: invoice.trackId,
      oxapayPayUrl: invoice.payLink,
      createdAt: new Date(),
    };
    await db.collection<OrderDoc>("orders").insertOne(doc);

    return NextResponse.json(
      {
        ok: true,
        orderType: doc.orderType,
        purchaseKind,
        planId: doc.planId || null,
        orderId,
        claimToken,
        amountUsd,
        bonusUsd,
        creditedUsd,
        selectedOffers: offers,
        payLink: invoice.payLink,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Could not initiate payment." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
