"use client";

import { userFacingError } from "@/lib/user-facing-error";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { captureAndGetReferralCode } from "@/lib/client-ref";
import {
  ALL_OFFER_IDS,
  API_UNLIMITED_PLANS,
  type ApiUnlimitedPlanId,
  computeOffersTotalUsd,
  computeTopupBonus,
  creditsToApproxSearches,
  getApiUnlimitedPlan,
  getPackagePlan,
  getTimePassPlan,
  MIN_STANDALONE_TOPUP_USD,
  OFFER_CATALOG,
  PACKAGE_PLANS,
  type PackagePlanId,
  sanitizeOffers,
  TIME_PASS_PLANS,
  type TimePassPlanId,
  type OfferId,
} from "@/lib/offers";
import type { PurchaseKind } from "@/lib/oxapay";
import { HumanCheck, type HumanProof } from "./HumanCheck";
import { CloseIcon, CopyIcon, SearchIcon } from "./Icons";

export type CheckoutKind = PurchaseKind | "voucher";

interface CheckoutPageViewProps {
  oxapayReady: boolean;
  turnstileSiteKey: string;
  authenticated: boolean;
  role: "anon" | "root" | "std" | "key";
  clientId?: string;
  userFullName?: string;
  userEmail?: string;
  existingOffers: OfferId[];
  initialKind?: CheckoutKind;
  initialPlanId?: string;
  initialAmountUsd?: number;
  initialOffers?: OfferId[];
}

interface ActiveOrderState {
  orderType: "new" | "upgrade";
  purchaseKind: PurchaseKind;
  planId?: string | null;
  orderId: string;
  claimToken: string;
  status: string;
  amountUsd: number;
  bonusUsd?: number;
  creditedUsd?: number;
  selectedOffers: OfferId[];
  clientId?: string | null;
  payLink?: string | null;
  passcode?: string;
  apiKeySecret?: string;
}

const PENDING_ORDER_KEY = "oxint_pending_order_v1";

export function CheckoutPageView({
  oxapayReady,
  turnstileSiteKey,
  authenticated,
  role,
  clientId,
  userFullName = "",
  userEmail = "",
  existingOffers = [],
  initialKind = "package",
  initialPlanId = "pro_24",
  initialAmountUsd = 15,
  initialOffers = ["email", "phone", "identity"],
}: CheckoutPageViewProps) {
  const ownedSet = useMemo(() => new Set(existingOffers), [existingOffers]);
  const invoiceRef = useRef<HTMLElement | null>(null);

  const [purchaseKind, setPurchaseKind] = useState<CheckoutKind>(initialKind);
  const [voucherCode, setVoucherCode] = useState("");
  const [packagePlanId, setPackagePlanId] = useState<PackagePlanId>(
    (getPackagePlan(initialPlanId)?.id as PackagePlanId) || "pro_24"
  );
  const [passPlanId, setPassPlanId] = useState<TimePassPlanId>(
    (getTimePassPlan(initialPlanId)?.id as TimePassPlanId) || "pass_yearly"
  );
  const [apiPlanId, setApiPlanId] = useState<ApiUnlimitedPlanId>(
    (getApiUnlimitedPlan(initialPlanId)?.id as ApiUnlimitedPlanId) || "api_3m"
  );
  const [apiKeyName, setApiKeyName] = useState("OXINT Unlimited API");
  const [topupText, setTopupText] = useState(String(Math.max(MIN_STANDALONE_TOPUP_USD, initialAmountUsd || 15)));
  const [customOffers, setCustomOffers] = useState<OfferId[]>(
    initialOffers.length > 0 ? sanitizeOffers(initialOffers) : ["email", "phone", "identity"]
  );
  const [customExtraText, setCustomExtraText] = useState("0");

  const [fullName, setFullName] = useState(userFullName);
  const [email, setEmail] = useState(userEmail);
  const [humanProof, setHumanProof] = useState<HumanProof | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);

  const [creating, setCreating] = useState(false);
  const [polling, setPolling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [order, setOrder] = useState<ActiveOrderState | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupOrderId, setLookupOrderId] = useState("");
  const [lookupEmail, setLookupEmail] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  useEffect(() => {
    captureAndGetReferralCode();
  }, []);

  const pollStatus = useCallback(async (orderId: string, claimToken: string) => {
    setPolling(true);
    try {
      const res = await fetch(
        `/api/payments/oxapay/status?orderId=${encodeURIComponent(orderId)}&claimToken=${encodeURIComponent(claimToken)}`,
        { cache: "no-store" }
      );
      const raw = await res.text();
      let data: {
        ok?: boolean;
        orderType?: "new" | "upgrade";
        purchaseKind?: PurchaseKind;
        planId?: string | null;
        orderId?: string;
        clientId?: string | null;
        status?: string;
        amountUsd?: number;
        bonusUsd?: number;
        creditedUsd?: number;
        selectedOffers?: OfferId[];
        payLink?: string | null;
        passcode?: string;
        apiKeySecret?: string;
      } = {};
      try {
        data = JSON.parse(raw);
      } catch {
        data = {};
      }
      if (res.ok && data.ok && data.orderId) {
        const next: ActiveOrderState = {
          orderType: data.orderType || "new",
          purchaseKind: data.purchaseKind || "package",
          planId: data.planId,
          orderId: data.orderId,
          claimToken,
          status: data.status || "pending",
          amountUsd: data.amountUsd || 0,
          bonusUsd: data.bonusUsd ?? 0,
          creditedUsd: data.creditedUsd ?? data.amountUsd ?? 0,
          selectedOffers: data.selectedOffers || [],
          clientId: data.clientId,
          payLink: data.payLink,
          passcode: data.passcode,
          apiKeySecret: data.apiKeySecret,
        };
        setOrder(next);
        if (next.status === "paid") {
          try {
            sessionStorage.removeItem(PENDING_ORDER_KEY);
          } catch {
            // ignore
          }
        }
      }
    } finally {
      setPolling(false);
    }
  }, []);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const oId = params.get("orderId");
      const cTok = params.get("claimToken");
      if (oId && cTok) {
        sessionStorage.setItem(PENDING_ORDER_KEY, JSON.stringify({ orderId: oId, claimToken: cTok }));
        void pollStatus(oId, cTok);
        return;
      }
      const saved = sessionStorage.getItem(PENDING_ORDER_KEY);
      if (saved) {
        const p = JSON.parse(saved) as { orderId?: string; claimToken?: string };
        if (p.orderId && p.claimToken) void pollStatus(p.orderId, p.claimToken);
      }
    } catch {
      // ignore
    }
  }, [pollStatus]);

  // Auto-poll pending payment status cleanly every 6 seconds while waiting
  useEffect(() => {
    if (!order || order.status !== "pending") return;
    const timer = setInterval(() => {
      void pollStatus(order.orderId, order.claimToken);
    }, 6000);
    return () => clearInterval(timer);
  }, [order, pollStatus]);

  const summary = useMemo(() => {
    if (purchaseKind === "package") {
      const pkg = getPackagePlan(packagePlanId)!;
      return {
        planId: pkg.id,
        title: pkg.name,
        totalPayUsd: pkg.priceUsd,
        bonusUsd: 0,
        creditedUsd: pkg.includedCreditsUsd,
        approxSearches: creditsToApproxSearches(pkg.includedCreditsUsd),
        note: `${pkg.dailyFreeLimit} free/day · ${pkg.maxSessions} devices · limit up to ${pkg.maxQueryLimit.toLocaleString()}`,
        offers: pkg.offers,
      };
    }
    if (purchaseKind === "pass") {
      const pass = getTimePassPlan(passPlanId)!;
      return {
        planId: pass.id,
        title: `${pass.name} (${pass.durationLabel})`,
        totalPayUsd: pass.priceUsd,
        bonusUsd: pass.bonusCreditsUsd,
        creditedUsd: pass.bonusCreditsUsd,
        approxSearches: pass.dailyFairUseLimit,
        note: `${pass.dailyFairUseLimit.toLocaleString()}/day cap · ${pass.maxSessions} devices · ${pass.freeApiKeySlots} free API slot(s)`,
        offers: pass.offers,
      };
    }
    if (purchaseKind === "topup") {
      const num = Math.max(0, Math.round((Number(topupText) || 0) * 100) / 100);
      const b = computeTopupBonus(num);
      return {
        planId: undefined,
        title: "Bonus Credit Top-Up",
        totalPayUsd: b.depositUsd,
        bonusUsd: b.bonusUsd,
        creditedUsd: b.totalCreditedUsd,
        approxSearches: creditsToApproxSearches(b.totalCreditedUsd),
        note: `${b.bonusLabel} (min $${MIN_STANDALONE_TOPUP_USD})`,
        offers: authenticated && role === "key" ? existingOffers : [],
      };
    }
    if (purchaseKind === "voucher") {
      return {
        planId: undefined,
        title: "INR (UPI) / Prepaid Voucher Code",
        totalPayUsd: 0,
        bonusUsd: 0,
        creditedUsd: 0,
        approxSearches: 0,
        note: "Redeem any OXV-XXXX-XXXX-XXXX code for instant account or upgrade activation",
        offers: [],
      };
    }
    if (purchaseKind === "api_unlimited") {
      const api = getApiUnlimitedPlan(apiPlanId)!;
      const scopes = customOffers.length > 0 ? customOffers : ALL_OFFER_IDS;
      return {
        planId: api.id,
        title: api.name,
        totalPayUsd: api.priceUsd,
        bonusUsd: 0,
        creditedUsd: 0,
        approxSearches: 4500,
        note: `Rate limits: 3/s · 120/m · 600/h · 4,500/24h (${api.durationDays} days)`,
        offers: scopes,
      };
    }
    // custom_offers
    const unowned = authenticated && role === "key"
      ? customOffers.filter((id) => !ownedSet.has(id))
      : customOffers;
    const extra = Math.max(0, Math.round((Number(customExtraText) || 0) * 100) / 100);
    const total = computeOffersTotalUsd(unowned, extra);
    const b = extra >= 5 ? computeTopupBonus(extra) : { bonusUsd: 0, totalCreditedUsd: extra };
    return {
      planId: undefined,
      title: `Custom Modules (${unowned.length})`,
      totalPayUsd: total,
      bonusUsd: b.bonusUsd,
      creditedUsd: total + b.bonusUsd,
      approxSearches: creditsToApproxSearches(total + b.bonusUsd),
      note: unowned.length > 0 ? `${unowned.length} unlocked modules + balance` : "Balance addition",
      offers: unowned,
    };
  }, [
    purchaseKind,
    packagePlanId,
    passPlanId,
    apiPlanId,
    topupText,
    customOffers,
    customExtraText,
    authenticated,
    role,
    existingOffers,
    ownedSet,
  ]);

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!authenticated) {
      if (fullName.trim().length < 2) {
        setErrorMsg("Full Name is required.");
        return;
      }
      if (!email.includes("@")) {
        setErrorMsg("Valid Email is required.");
        return;
      }
      if (!humanProof) {
        setErrorMsg("Complete the security check to continue.");
        return;
      }
    }

    if (purchaseKind === "voucher") {
      const cleanCode = voucherCode.trim();
      if (cleanCode.length < 8) {
        setErrorMsg("Enter a valid voucher code (e.g. OXV-XXXX-XXXX-XXXX).");
        return;
      }
      setCreating(true);
      setErrorMsg(null);
      try {
        const res = await fetch("/api/redeem", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: cleanCode,
            fullName: fullName.trim(),
            email: email.trim(),
            apiKeyName: apiKeyName.trim(),
            referralCode: captureAndGetReferralCode(),
            ...(humanProof || {}),
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          orderId?: string;
          orderType?: "new" | "upgrade";
          purchaseKind?: PurchaseKind;
          planId?: string | null;
          amountUsd?: number;
          bonusUsd?: number;
          creditedUsd?: number;
          selectedOffers?: OfferId[];
          clientId?: string;
          passcode?: string;
          apiKeySecret?: string;
          benefitLabel?: string;
        };
        if (!res.ok || !data.ok || !data.orderId) {
          setErrorMsg(userFacingError(data.error, "Could not redeem voucher code.", res.status));
          if (!authenticated) setCaptchaReset((n) => n + 1);
          return;
        }
        setOrder({
          orderType: data.orderType || "new",
          purchaseKind: data.purchaseKind || "topup",
          planId: data.planId,
          orderId: data.orderId,
          claimToken: "",
          status: "paid",
          amountUsd: data.amountUsd || 0,
          bonusUsd: data.bonusUsd ?? 0,
          creditedUsd: data.creditedUsd ?? data.amountUsd ?? 0,
          selectedOffers: data.selectedOffers || [],
          clientId: data.clientId,
          passcode: data.passcode,
          apiKeySecret: data.apiKeySecret,
        });
        setVoucherCode("");
        setTimeout(() => {
          invoiceRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 120);
      } catch {
        setErrorMsg("Network error redeeming voucher.");
      } finally {
        setCreating(false);
      }
      return;
    }

    if (purchaseKind === "topup" && summary.totalPayUsd < MIN_STANDALONE_TOPUP_USD) {
      setErrorMsg(`Minimum top-up is $${MIN_STANDALONE_TOPUP_USD}.00.`);
      return;
    }
    if (summary.totalPayUsd < 1) {
      setErrorMsg("Select a valid plan or at least $1.00 total.");
      return;
    }

    setCreating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/payments/oxapay/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderType: authenticated && role === "key" ? "upgrade" : "new",
          purchaseKind,
          planId: summary.planId,
          apiKeyName: apiKeyName.trim(),
          selectedOffers: summary.offers,
          customAmountUsd:
            purchaseKind === "topup"
              ? summary.totalPayUsd
              : purchaseKind === "custom_offers"
                ? Math.max(0, Number(customExtraText) || 0)
                : 0,
          fullName: fullName.trim(),
          email: email.trim(),
          referralCode: captureAndGetReferralCode(),
          ...(humanProof || {}),
        }),
      });
      const raw = await res.text();
      let data: {
        ok?: boolean;
        error?: string;
        orderType?: "new" | "upgrade";
        purchaseKind?: PurchaseKind;
        planId?: string | null;
        orderId?: string;
        claimToken?: string;
        amountUsd?: number;
        bonusUsd?: number;
        creditedUsd?: number;
        selectedOffers?: OfferId[];
        payLink?: string;
      } = {};
      try {
        data = JSON.parse(raw);
      } catch {
        data = {};
      }
      if (!res.ok || !data.ok || !data.orderId || !data.claimToken || !data.payLink) {
        setErrorMsg(userFacingError(data.error, "Could not create OxaPay invoice.", res.status));
        if (!authenticated) setCaptchaReset((n) => n + 1);
        return;
      }

      const next: ActiveOrderState = {
        orderType: data.orderType || "new",
        purchaseKind: data.purchaseKind || purchaseKind,
        planId: data.planId,
        orderId: data.orderId,
        claimToken: data.claimToken,
        status: "pending",
        amountUsd: data.amountUsd || summary.totalPayUsd,
        bonusUsd: data.bonusUsd ?? summary.bonusUsd,
        creditedUsd: data.creditedUsd ?? summary.creditedUsd,
        selectedOffers: data.selectedOffers || summary.offers,
        payLink: data.payLink,
      };
      setOrder(next);
      try {
        sessionStorage.setItem(
          PENDING_ORDER_KEY,
          JSON.stringify({ orderId: data.orderId, claimToken: data.claimToken })
        );
      } catch {
        // ignore
      }
      setTimeout(() => {
        invoiceRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 120);
      window.open(data.payLink, "_blank", "noopener,noreferrer");
    } catch {
      setErrorMsg("Network error connecting to OxaPay checkout.");
    } finally {
      setCreating(false);
    }
  }

  async function autoSignInWithPasscode(code: string) {
    await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: code }),
    });
    window.location.replace("/");
  }

  function copyValue(key: string, text: string) {
    navigator.clipboard?.writeText(text);
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1400);
  }

  return (
    <section className="paper-scope" style={{ padding: "2.25rem max(1rem, 3%) 4rem" }}>
      <div style={{ maxInlineSize: "1200px", marginInline: "auto", display: "grid", gap: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "clamp(1.65rem, 3vw, 2.25rem)", fontWeight: 500 }}>
              OxaPay Checkout
            </h1>
            <span style={{ fontSize: "0.85rem", color: "var(--slate-muted)" }}>
              Access is activated after payment confirmation · Up to 5% underpayment accepted
            </span>
          </div>
          <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className="paper-btn"
              onClick={() => {
                setLookupOpen((p) => !p);
                setLookupError(null);
              }}
            >
              {lookupOpen ? "Close Lookup" : "Track / Resume Order"}
            </button>
            <Link href="/pricing" className="paper-btn" style={{ textDecoration: "none" }}>
              ← View All Pricing
            </Link>
          </div>
        </div>

        {lookupOpen && (
          <div className="ivory-card" style={{ padding: "1rem 1.2rem", display: "grid", gap: "0.75rem" }}>
            <strong style={{ fontSize: "0.94rem" }}>Check or Resume an Existing OxaPay Order</strong>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))", gap: "0.6rem", alignItems: "end" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.22rem" }}>Order ID *</label>
                <input
                  type="text"
                  className="ivory-input font-mono"
                  placeholder="OX1A2B3C4D5E"
                  value={lookupOrderId}
                  onChange={(e) => setLookupOrderId(e.target.value.toUpperCase())}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.22rem" }}>Checkout Email *</label>
                <input
                  type="email"
                  className="ivory-input"
                  placeholder="you@domain.com"
                  value={lookupEmail}
                  onChange={(e) => setLookupEmail(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="pine-submit-btn"
                disabled={lookupLoading}
                onClick={async () => {
                  setLookupLoading(true);
                  setLookupError(null);
                  try {
                    const r = await fetch("/api/payments/oxapay/lookup", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ orderId: lookupOrderId.trim(), email: lookupEmail.trim() }),
                    });
                    const d = (await r.json()) as { ok?: boolean; error?: string } & Partial<ActiveOrderState>;
                    if (!r.ok || !d.ok || !d.orderId) {
                      setLookupError(userFacingError(d.error, "Could not find the order. Please try again.", r.status));
                    } else {
                      setOrder({
                        orderType: d.orderType || "new",
                        purchaseKind: d.purchaseKind || "package",
                        planId: d.planId,
                        orderId: d.orderId,
                        claimToken: "",
                        status: d.status || "pending",
                        amountUsd: d.amountUsd || 0,
                        bonusUsd: d.bonusUsd ?? 0,
                        creditedUsd: d.creditedUsd ?? d.amountUsd ?? 0,
                        selectedOffers: d.selectedOffers || [],
                        clientId: d.clientId,
                        payLink: d.payLink,
                        passcode: d.passcode,
                        apiKeySecret: d.apiKeySecret,
                      });
                      setLookupOpen(false);
                      setTimeout(() => {
                        invoiceRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                      }, 120);
                    }
                  } catch {
                    setLookupError("Network error looking up order.");
                  } finally {
                    setLookupLoading(false);
                  }
                }}
              >
                {lookupLoading ? "Checking..." : "Find Order"}
              </button>
            </div>
            {lookupError && (
              <p style={{ margin: 0, fontSize: "0.82rem", fontWeight: 600 }}>{lookupError}</p>
            )}
          </div>
        )}

        {order && (
          <div
            className="slate-scope"
            style={{
              backgroundColor: "var(--slate)",
              color: "var(--ivory)",
              padding: "0.75rem 1rem",
              borderRadius: "0.75rem",
              border: "1px solid var(--mist)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.5rem",
            }}
          >
            <span className="font-mono" style={{ fontSize: "0.78rem", color: "var(--mist)" }}>
              Order #{order.orderId} · {order.status.toUpperCase()} (${order.amountUsd.toFixed(2)})
            </span>
            <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
              {order.status !== "paid" && order.payLink && (
                <a
                  href={order.payLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="slate-btn"
                  style={{ textDecoration: "none", backgroundColor: "var(--mist)", color: "var(--slate)", fontWeight: 700, fontSize: "0.76rem" }}
                >
                  Open OxaPay ↗
                </a>
              )}
              <button
                type="button"
                className="slate-btn"
                style={{ fontSize: "0.76rem" }}
                onClick={() => invoiceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
              >
                {order.status === "paid" ? "View Credentials ↓" : "View Invoice ↓"}
              </button>
            </div>
          </div>
        )}

        {/* Category Switcher */}
        <div className="paper-tab-bar" role="tablist" aria-label="Checkout category">
          {[
            { id: "package" as const, label: "Credit Packs" },
            { id: "pass" as const, label: "Unlimited Passes" },
            { id: "topup" as const, label: "Bonus Top-Up" },
            { id: "api_unlimited" as const, label: "Unlimited API Key" },
            { id: "custom_offers" as const, label: "Custom Modules" },
            { id: "voucher" as const, label: "INR / Redeem Code" },
          ].map((k) => (
            <button
              key={k.id}
              type="button"
              role="tab"
              aria-selected={purchaseKind === k.id}
              className="paper-tab-btn"
              onClick={() => setPurchaseKind(k.id)}
            >
              {k.label}
            </button>
          ))}
        </div>

        <div className="checkout-grid">
          {/* Left Column: Config & Identity */}
          <form className="ivory-card" onSubmit={handleCreateInvoice} style={{ padding: "clamp(1.1rem, 3vw, 1.5rem)", display: "grid", gap: "1.1rem" }}>
            {authenticated && role === "key" ? (
              <div
                style={{
                  padding: "0.75rem 0.95rem",
                  borderRadius: "0.65rem",
                  backgroundColor: "rgba(46, 68, 61, 0.08)",
                  border: "1px solid var(--pine)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "0.5rem",
                }}
              >
                <div>
                  <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--pine)", fontWeight: 700 }}>
                    UPGRADING ACCOUNT {clientId || ""}
                  </span>
                  <div style={{ fontSize: "0.88rem", fontWeight: 600 }}>
                    {userFullName || "Active Client"} ({userEmail || "verified"})
                  </div>
                </div>
                <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>
                  Keeps same Passcode
                </span>
              </div>
            ) : !authenticated ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: "0.75rem" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, marginBlockEnd: "0.3rem" }}>Full Name *</label>
                  <input
                    type="text"
                    required
                    className="ivory-input"
                    placeholder="Your full name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, marginBlockEnd: "0.3rem" }}>Email *</label>
                  <input
                    type="email"
                    required
                    className="ivory-input"
                    placeholder="you@domain.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>
            ) : null}

            {/* Plan Specific Selector */}
            {purchaseKind === "package" && (
              <div style={{ display: "grid", gap: "0.55rem" }}>
                <strong style={{ fontSize: "0.9rem" }}>Select Credit Package</strong>
                {PACKAGE_PLANS.map((p) => (
                  <label
                    key={p.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.6rem",
                      padding: "0.72rem 0.9rem",
                      borderRadius: "0.65rem",
                      border: packagePlanId === p.id ? "1.5px solid var(--pine)" : "1px solid var(--border-paper)",
                      backgroundColor: packagePlanId === p.id ? "rgba(46, 68, 61, 0.08)" : "var(--paper)",
                      cursor: "pointer",
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                      <input
                        type="radio"
                        name="pkg"
                        checked={packagePlanId === p.id}
                        onChange={() => setPackagePlanId(p.id)}
                        style={{ accentColor: "var(--pine)" }}
                      />
                      <span>
                        <strong style={{ display: "block", fontSize: "0.88rem" }}>{p.name}</strong>
                        <span style={{ fontSize: "0.73rem", color: "var(--slate-muted)" }}>
                          ${p.includedCreditsUsd} credits (~{creditsToApproxSearches(p.includedCreditsUsd)} searches) + {p.dailyFreeLimit}/day + {p.maxSessions} devices
                        </span>
                      </span>
                    </span>
                    <strong className="font-mono" style={{ fontSize: "1rem", color: "var(--pine)" }}>${p.priceUsd}</strong>
                  </label>
                ))}
              </div>
            )}

            {purchaseKind === "pass" && (
              <div style={{ display: "grid", gap: "0.55rem" }}>
                <strong style={{ fontSize: "0.9rem" }}>Select Unlimited Time Pass</strong>
                {TIME_PASS_PLANS.map((p) => (
                  <label
                    key={p.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.6rem",
                      padding: "0.72rem 0.9rem",
                      borderRadius: "0.65rem",
                      border: passPlanId === p.id ? "1.5px solid var(--pine)" : "1px solid var(--border-paper)",
                      backgroundColor: passPlanId === p.id ? "rgba(46, 68, 61, 0.08)" : "var(--paper)",
                      cursor: "pointer",
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                      <input
                        type="radio"
                        name="pass"
                        checked={passPlanId === p.id}
                        onChange={() => setPassPlanId(p.id)}
                        style={{ accentColor: "var(--pine)" }}
                      />
                      <span>
                        <strong style={{ display: "block", fontSize: "0.88rem" }}>
                          {p.name} · {p.durationLabel}
                        </strong>
                        <span style={{ fontSize: "0.73rem", color: "var(--slate-muted)" }}>
                          {p.dailyFairUseLimit}/day · {p.maxSessions} devices
                          {p.bonusCreditsUsd > 0 ? ` · +$${p.bonusCreditsUsd} API balance` : ""}
                        </span>
                      </span>
                    </span>
                    <strong className="font-mono" style={{ fontSize: "1rem", color: "var(--pine)" }}>${p.priceUsd}</strong>
                  </label>
                ))}
              </div>
            )}

            {purchaseKind === "topup" && (
              <div style={{ display: "grid", gap: "0.75rem" }}>
                <strong style={{ fontSize: "0.9rem" }}>Top-Up Amount (USD, Min $5)</strong>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  {[5, 10, 15, 30, 75, 100].map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={Number(topupText) === v ? "pine-submit-btn" : "paper-btn"}
                      style={{ fontSize: "0.78rem", padding: "0.35rem 0.65rem" }}
                      onClick={() => setTopupText(String(v))}
                    >
                      ${v}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={MIN_STANDALONE_TOPUP_USD}
                  step="0.5"
                  className="ivory-input font-mono"
                  value={topupText}
                  onChange={(e) => setTopupText(e.target.value)}
                />
              </div>
            )}

            {(purchaseKind === "api_unlimited" || purchaseKind === "custom_offers") && (
              <div style={{ display: "grid", gap: "0.75rem" }}>
                {purchaseKind === "api_unlimited" && (
                  <>
                    <strong style={{ fontSize: "0.9rem" }}>Select Unlimited API Duration</strong>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 135px), 1fr))", gap: "0.5rem" }}>
                      {API_UNLIMITED_PLANS.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          className={apiPlanId === a.id ? "pine-submit-btn" : "paper-btn"}
                          style={{ padding: "0.6rem 0.7rem", display: "grid", gap: "0.1rem", textAlign: "left" }}
                          onClick={() => setApiPlanId(a.id)}
                        >
                          <strong style={{ fontSize: "0.82rem" }}>{a.durationLabel}</strong>
                          <span className="font-mono" style={{ fontSize: "0.86rem" }}>${a.priceUsd}</span>
                        </button>
                      ))}
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>
                        API Key Label
                      </label>
                      <input
                        type="text"
                        className="ivory-input"
                        value={apiKeyName}
                        onChange={(e) => setApiKeyName(e.target.value)}
                        placeholder="My Reseller Bot Key"
                      />
                    </div>
                  </>
                )}

                <div>
                  <span style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, marginBlockEnd: "0.4rem" }}>
                    {purchaseKind === "api_unlimited" ? "API Key Service Scopes" : "Modules to Unlock"}
                  </span>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 175px), 1fr))", gap: "0.45rem" }}>
                    {OFFER_CATALOG.map((o) => {
                      const owned = purchaseKind === "custom_offers" && authenticated && role === "key" && ownedSet.has(o.id);
                      const checked = owned || customOffers.includes(o.id);
                      return (
                        <label
                          key={o.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "0.4rem",
                            padding: "0.45rem 0.6rem",
                            borderRadius: "0.5rem",
                            border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)",
                            backgroundColor: checked ? "rgba(46, 68, 61, 0.08)" : "var(--paper)",
                            fontSize: "0.78rem",
                            cursor: owned ? "default" : "pointer",
                          }}
                        >
                          <span style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={owned}
                              onChange={() =>
                                setCustomOffers((prev) =>
                                  prev.includes(o.id) ? prev.filter((x) => x !== o.id) : [...prev, o.id]
                                )
                              }
                              style={{ accentColor: "var(--pine)" }}
                            />
                            <span>{o.label}</span>
                          </span>
                          {purchaseKind === "custom_offers" && (
                            <span className="font-mono" style={{ fontSize: "0.7rem", color: "var(--pine)" }}>
                              {owned ? "Owned" : `$${o.priceUsd}`}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>

                {purchaseKind === "custom_offers" && (
                  <div>
                    <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.25rem" }}>
                      Extra Top-Up Credits (USD)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      className="ivory-input font-mono"
                      value={customExtraText}
                      onChange={(e) => setCustomExtraText(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            {purchaseKind === "voucher" && (
              <div style={{ display: "grid", gap: "0.85rem" }}>
                <div
                  style={{
                    padding: "0.9rem 1rem",
                    borderRadius: "0.65rem",
                    backgroundColor: "var(--paper)",
                    border: "1px solid var(--border-paper)",
                    display: "grid",
                    gap: "0.35rem",
                  }}
                >
                  <strong style={{ fontSize: "0.9rem", color: "var(--slate)" }}>
                    Pay via INR (UPI / IMPS) or Redeem Partner Code
                  </strong>
                  <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--slate-muted)", lineHeight: 1.5 }}>
                    Want to pay in INR via UPI without exchange hassles? Message{" "}
                    <a
                      href="https://t.me/thatonearyan"
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "var(--pine)", fontWeight: 700 }}
                    >
                      t.me/thatonearyan
                    </a>{" "}
                    with your plan or top-up amount, receive an instant single-use{" "}
                    <code className="font-mono">OXV-XXXX-XXXX-XXXX</code> code, and paste it below for immediate activation.
                  </p>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, marginBlockEnd: "0.3rem" }}>
                    Voucher Code *
                  </label>
                  <input
                    type="text"
                    required
                    className="ivory-input font-mono"
                    placeholder="OXV-XXXX-XXXX-XXXX"
                    value={voucherCode}
                    onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                    style={{ letterSpacing: "0.06em", fontWeight: 700 }}
                  />
                </div>
              </div>
            )}

            {!authenticated && (
              <HumanCheck
                siteKey={turnstileSiteKey}
                action="checkout"
                resetSignal={captchaReset}
                onProofChange={setHumanProof}
              />
            )}

            {errorMsg && (
              <p role="alert" style={{ margin: 0, padding: "0.6rem 0.8rem", borderRadius: "0.5rem", backgroundColor: "rgba(35,52,64,0.08)", fontWeight: 600, fontSize: "0.84rem" }}>
                {errorMsg}
              </p>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", paddingBlockStart: "0.6rem", borderBlockStart: "1px solid var(--border-paper)" }}>
              <div>
                <div style={{ fontSize: "0.76rem", color: "var(--slate-muted)" }}>{summary.note}</div>
                <strong className="font-serif tabular-nums" style={{ fontSize: "1.7rem", color: "var(--pine)" }}>
                  {purchaseKind === "voucher" ? "Voucher Activation" : `$${summary.totalPayUsd.toFixed(2)} USD`}
                </strong>
                {summary.bonusUsd > 0 && (
                  <span className="font-mono" style={{ display: "block", fontSize: "0.74rem", color: "var(--pine)", fontWeight: 700 }}>
                    Includes +${summary.bonusUsd.toFixed(2)} bonus (${summary.creditedUsd.toFixed(2)} total)
                  </span>
                )}
              </div>

              <button
                type="submit"
                className="pine-submit-btn"
                disabled={
                  creating ||
                  (purchaseKind === "voucher"
                    ? voucherCode.trim().length < 8
                    : !oxapayReady || summary.totalPayUsd < 1)
                }
              >
                <SearchIcon width={15} height={15} />
                <span>
                  {purchaseKind === "voucher"
                    ? creating
                      ? "Redeeming Voucher..."
                      : "Redeem & Activate Now"
                    : !oxapayReady
                      ? "OxaPay Offline"
                      : creating
                        ? "Creating Invoice..."
                        : `Pay $${summary.totalPayUsd.toFixed(2)} via OxaPay`}
                </span>
              </button>
            </div>
          </form>

          {/* Right Column: Spacious Live OxaPay Invoice & Settlement Panel */}
          <aside
            id="checkout-invoice-panel"
            ref={invoiceRef}
            className="slate-scope checkout-aside"
            style={{
              backgroundColor: "var(--slate)",
              color: "var(--ivory)",
              padding: "clamp(1.2rem, 3vw, 1.6rem)",
              borderRadius: "1rem",
              border: "1px solid var(--border-slate)",
              display: "grid",
              gap: "1rem",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <span className="font-mono" style={{ fontSize: "0.74rem", color: "var(--mist)", textTransform: "uppercase" }}>
                {order ? `INVOICE #${order.orderId}` : "CHECKOUT PREVIEW"}
              </span>
              {order && (
                <span
                  className="font-mono"
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    padding: "0.16rem 0.55rem",
                    borderRadius: "999px",
                    backgroundColor: order.status === "paid" ? "var(--pine)" : "rgba(169,201,213,0.18)",
                    color: order.status === "paid" ? "var(--ivory)" : "var(--mist)",
                  }}
                >
                  {order.status.toUpperCase()}
                </span>
              )}
            </div>

            {!order ? (
              <div style={{ display: "grid", gap: "0.75rem" }}>
                <h2 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 500, color: "var(--ivory)" }}>
                  {summary.title}
                </h2>
                <div style={{ fontSize: "0.85rem", color: "rgba(255,252,245,0.78)", display: "grid", gap: "0.35rem" }}>
                  {purchaseKind === "voucher" ? (
                    <>
                      <div>• Mode: <strong style={{ color: "var(--ivory)" }}>Instant Single-Use Code Redemption</strong></div>
                      <div>• Eligible Tiers: <strong style={{ color: "var(--mist)" }}>Packages, Passes, Top-Ups &amp; API Keys</strong></div>
                      <div>• INR / UPI Option: <strong style={{ color: "var(--ivory)" }}>Get code via Telegram support</strong></div>
                    </>
                  ) : (
                    <>
                      <div>• Payment Due: <strong style={{ color: "var(--ivory)" }}>${summary.totalPayUsd.toFixed(2)} USD</strong></div>
                      {summary.creditedUsd > 0 && (
                        <div>
                          • Wallet Added: <strong style={{ color: "var(--mist)" }}>${summary.creditedUsd.toFixed(2)}</strong> (~{summary.approxSearches.toLocaleString()} searches)
                        </div>
                      )}
                      <div>• Crypto Gateway: <strong style={{ color: "var(--ivory)" }}>OxaPay (USDT, BTC, LTC, SOL, TON, TRX)</strong></div>
                      <div>• Underpayment Buffer: <strong style={{ color: "var(--mist)" }}>5% auto-accepted</strong></div>
                      <div>• Backup Delivery: <strong style={{ color: "var(--ivory)" }}>Screen reveal + receipt email</strong></div>
                    </>
                  )}
                </div>
                <p style={{ margin: 0, fontSize: "0.78rem", color: "rgba(255,252,245,0.62)", lineHeight: 1.5 }}>
                  Your OxaPay payment link opens when the invoice is ready. Help &amp; order recovery:{" "}
                  <a href="mailto:support@oxint.in" style={{ color: "var(--mist)" }}>support@oxint.in</a> ·{" "}
                  <a href="https://t.me/thatonearyan" target="_blank" rel="noopener noreferrer" style={{ color: "var(--mist)" }}>t.me/thatonearyan</a> ·{" "}
                  <Link href="/faq" style={{ color: "var(--mist)" }}>FAQ</Link>.
                </p>
              </div>
            ) : order.status === "paid" ? (
              <div style={{ display: "grid", gap: "0.85rem" }}>
                <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--mist)" }}>
                  Payment Confirmed — Account Activated
                </div>

                {order.clientId && (
                  <div style={{ padding: "0.7rem 0.85rem", borderRadius: "0.6rem", backgroundColor: "rgba(255,252,245,0.06)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div className="font-mono" style={{ fontSize: "0.68rem", color: "var(--mist)" }}>CLIENT ID</div>
                      <strong className="font-mono" style={{ fontSize: "1.05rem" }}>{order.clientId}</strong>
                    </div>
                    <button type="button" className="slate-btn" style={{ padding: "0.25rem 0.55rem" }} onClick={() => copyValue("cid", order.clientId!)}>
                      <CopyIcon width={13} height={13} />
                      <span>{copiedId === "cid" ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                )}

                {order.passcode && (
                  <div style={{ padding: "0.7rem 0.85rem", borderRadius: "0.6rem", backgroundColor: "rgba(255,252,245,0.06)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                    <div>
                      <div className="font-mono" style={{ fontSize: "0.68rem", color: "var(--mist)" }}>PASSCODE</div>
                      <strong className="font-mono" style={{ fontSize: "1.1rem" }}>{order.passcode}</strong>
                    </div>
                    <button type="button" className="slate-btn" style={{ padding: "0.25rem 0.55rem" }} onClick={() => copyValue("pass", order.passcode!)}>
                      <CopyIcon width={13} height={13} />
                      <span>{copiedId === "pass" ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                )}

                {order.apiKeySecret && (
                  <div style={{ padding: "0.7rem 0.85rem", borderRadius: "0.6rem", backgroundColor: "rgba(255,252,245,0.06)", display: "grid", gap: "0.45rem" }}>
                    <div className="font-mono" style={{ fontSize: "0.68rem", color: "var(--mist)" }}>UNLIMITED API KEY</div>
                    <code className="font-mono" style={{ fontSize: "0.82rem", wordBreak: "break-all" }}>{order.apiKeySecret}</code>
                    <button type="button" className="slate-btn" style={{ justifySelf: "start", padding: "0.25rem 0.55rem" }} onClick={() => copyValue("api", order.apiKeySecret!)}>
                      <CopyIcon width={13} height={13} />
                      <span>{copiedId === "api" ? "Copied ✓" : "Copy API Key"}</span>
                    </button>
                  </div>
                )}

                <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
                  {order.passcode ? (
                    <button type="button" className="pine-submit-btn" onClick={() => void autoSignInWithPasscode(order.passcode!)}>
                      Sign In &amp; Open Console →
                    </button>
                  ) : (
                    <Link href="/" prefetch={false} className="pine-submit-btn" style={{ textDecoration: "none" }}>
                      Return to Workspace →
                    </Link>
                  )}
                  {order.apiKeySecret && (
                    <Link href="/api-access" className="slate-btn" style={{ textDecoration: "none" }}>
                      Manage in API Studio
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ display: "grid", gap: "0.85rem" }}>
                <div style={{ fontSize: "1.1rem", fontWeight: 600 }}>
                  Waiting for payment confirmation (${order.amountUsd.toFixed(2)})
                </div>
                <p style={{ margin: 0, fontSize: "0.82rem", color: "rgba(255,252,245,0.78)" }}>
                  Complete crypto transfer in the OxaPay tab. Your payment status updates automatically.
                </p>
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  {order.payLink && (
                    <a
                      href={order.payLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="slate-btn"
                      style={{ textDecoration: "none", backgroundColor: "var(--mist)", color: "var(--slate)", fontWeight: 700 }}
                    >
                      Open OxaPay Payment ↗
                    </a>
                  )}
                  <button
                    type="button"
                    className="slate-btn"
                    disabled={polling}
                    onClick={() => void pollStatus(order.orderId, order.claimToken)}
                  >
                    {polling ? "Checking..." : "Check Status Now"}
                  </button>
                  <button
                    type="button"
                    className="slate-btn"
                    aria-label="Clear active order"
                    onClick={() => {
                      setOrder(null);
                      try {
                        sessionStorage.removeItem(PENDING_ORDER_KEY);
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    <CloseIcon width={14} height={14} />
                  </button>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
}
