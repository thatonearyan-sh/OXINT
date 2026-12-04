"use client";

import { userFacingError } from "@/lib/user-facing-error";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ALL_OFFER_IDS, computeOffersTotalUsd, OFFER_CATALOG, type OfferId } from "@/lib/offers";
import { HumanCheck, type HumanProof } from "./HumanCheck";
import { CloseIcon, CopyIcon, SearchIcon } from "./Icons";

interface StorefrontCheckoutProps {
  mode?: "new" | "upgrade";
  oxapayReady?: boolean;
  existingOffers?: OfferId[];
  clientId?: string;
  initialFullName?: string;
  initialEmail?: string;
  dailyFreeRemaining?: number | null;
  dailyFreeLimit?: number | null;
  creditsUsd?: number | null;
  turnstileSiteKey?: string;
  onUnlockWithPasscode?: (passcode: string) => void;
  onUpgradeConfirmed?: () => void;
  onClose?: () => void;
}

interface ActiveOrderState {
  orderType: "new" | "upgrade";
  orderId: string;
  claimToken: string;
  status: string;
  amountUsd: number;
  selectedOffers: OfferId[];
  clientId?: string | null;
  payLink?: string | null;
  passcode?: string;
}

const PENDING_ORDER_KEY = "oxint_pending_order_v1";

export function StorefrontCheckout({
  mode = "new",
  oxapayReady = true,
  existingOffers = [],
  clientId,
  initialFullName = "",
  initialEmail = "",
  dailyFreeRemaining = null,
  dailyFreeLimit = null,
  creditsUsd = null,
  turnstileSiteKey = "",
  onUnlockWithPasscode,
  onUpgradeConfirmed,
  onClose,
}: StorefrontCheckoutProps) {
  const isUpgrade = mode === "upgrade";
  const existingSet = useMemo(() => new Set(existingOffers), [existingOffers]);

  const [selectedOffers, setSelectedOffers] = useState<OfferId[]>(() =>
    isUpgrade ? [] : ["email", "phone", "identity"]
  );
  const [extraAmountText, setExtraAmountText] = useState("");
  const [fullName, setFullName] = useState(initialFullName);
  const [email, setEmail] = useState(initialEmail);
  const [humanProof, setHumanProof] = useState<HumanProof | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [order, setOrder] = useState<ActiveOrderState | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const confirmedOrderRef = useRef<string | null>(null);

  const extraNum = useMemo(() => {
    const parsed = Number(extraAmountText);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
  }, [extraAmountText]);

  const newlySelected = useMemo(
    () => (isUpgrade ? selectedOffers.filter((id) => !existingSet.has(id)) : selectedOffers),
    [isUpgrade, selectedOffers, existingSet]
  );

  const totalUsd = useMemo(() => {
    if (isUpgrade) {
      if (newlySelected.length === 0 && extraNum === 0) return 0;
      return Math.max(1, computeOffersTotalUsd(newlySelected, extraNum));
    }
    return Math.max(newlySelected.length > 0 ? 1 : 0, computeOffersTotalUsd(newlySelected, extraNum));
  }, [isUpgrade, newlySelected, extraNum]);

  const pollOrderStatus = useCallback(
    async (orderId: string, claimToken: string) => {
      try {
        const res = await fetch(
          `/api/payments/oxapay/status?orderId=${encodeURIComponent(orderId)}&claimToken=${encodeURIComponent(claimToken)}`,
          { cache: "no-store" }
        );
        const raw = await res.text();
        let data: {
          ok?: boolean;
          orderType?: "new" | "upgrade";
          orderId?: string;
          clientId?: string | null;
          status?: string;
          amountUsd?: number;
          selectedOffers?: OfferId[];
          payLink?: string | null;
          passcode?: string;
        } = {};
        try {
          data = JSON.parse(raw);
        } catch {
          data = {};
        }
        if (res.ok && data.ok && data.orderId) {
          const nextState: ActiveOrderState = {
            orderType: data.orderType || "new",
            orderId: data.orderId,
            claimToken,
            status: data.status || "pending",
            amountUsd: data.amountUsd || 0,
            selectedOffers: data.selectedOffers || [],
            clientId: data.clientId,
            payLink: data.payLink,
            passcode: data.passcode,
          };
          setOrder(nextState);
          if (
            nextState.status === "paid" &&
            nextState.orderType === "upgrade" &&
            confirmedOrderRef.current !== nextState.orderId
          ) {
            confirmedOrderRef.current = nextState.orderId;
            try {
              sessionStorage.removeItem(PENDING_ORDER_KEY);
            } catch {
              // ignore
            }
            onUpgradeConfirmed?.();
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    },
    [onUpgradeConfirmed]
  );

  // Resume pending return URL (?orderId=...&claimToken=...) or stored pending order
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlOrderId = params.get("orderId");
      const urlClaim = params.get("claimToken");
      if (urlOrderId && urlClaim) {
        sessionStorage.setItem(
          PENDING_ORDER_KEY,
          JSON.stringify({ orderId: urlOrderId, claimToken: urlClaim })
        );
        void pollOrderStatus(urlOrderId, urlClaim);
        return;
      }
      const saved = sessionStorage.getItem(PENDING_ORDER_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { orderId?: string; claimToken?: string };
        if (parsed.orderId && parsed.claimToken) {
          void pollOrderStatus(parsed.orderId, parsed.claimToken);
        }
      }
    } catch {
      // Ignore
    }
  }, [pollOrderStatus]);

  function toggleOffer(id: OfferId) {
    if (isUpgrade && existingSet.has(id)) return;
    setSelectedOffers((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (isUpgrade) {
      if (newlySelected.length === 0 && extraNum < 1) {
        setErrorMsg("Select new modules to unlock or enter at least $1.00 top-up credits.");
        return;
      }
    } else {
      if (fullName.trim().length < 2) {
        setErrorMsg("Full Name is required.");
        return;
      }
      if (!email.includes("@")) {
        setErrorMsg("Valid Email is required.");
        return;
      }
      if (newlySelected.length === 0) {
        setErrorMsg("Select at least one feature checkbox.");
        return;
      }
      if (!humanProof) {
        setErrorMsg("Complete the robot verification check.");
        return;
      }
    }

    setCreating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/payments/oxapay/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderType: isUpgrade ? "upgrade" : "new",
          selectedOffers: newlySelected,
          customAmountUsd: extraNum,
          fullName: fullName.trim(),
          email: email.trim(),
          ...(humanProof || {}),
        }),
      });
      const raw = await res.text();
      let data: {
        ok?: boolean;
        orderType?: "new" | "upgrade";
        error?: string;
        orderId?: string;
        claimToken?: string;
        amountUsd?: number;
        selectedOffers?: OfferId[];
        payLink?: string;
      } = {};
      try {
        data = JSON.parse(raw);
      } catch {
        data = {};
      }
      if (!res.ok || !data.ok || !data.orderId || !data.claimToken || !data.payLink) {
        setErrorMsg(userFacingError(data.error, "Unable to create OxaPay checkout.", res.status));
        if (!isUpgrade) setCaptchaReset((n) => n + 1);
        return;
      }
      const nextOrder: ActiveOrderState = {
        orderType: data.orderType || (isUpgrade ? "upgrade" : "new"),
        orderId: data.orderId,
        claimToken: data.claimToken,
        status: "pending",
        amountUsd: data.amountUsd || totalUsd,
        selectedOffers: data.selectedOffers || newlySelected,
        payLink: data.payLink,
      };
      setOrder(nextOrder);
      try {
        sessionStorage.setItem(
          PENDING_ORDER_KEY,
          JSON.stringify({ orderId: data.orderId, claimToken: data.claimToken })
        );
      } catch {
        // Ignore storage error
      }
      window.open(data.payLink, "_blank", "noopener,noreferrer");
    } catch {
      setErrorMsg("Network error connecting to checkout.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="ivory-card" style={{ padding: "clamp(1.2rem, 3vw, 1.65rem)", display: "grid", gap: "1.05rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.3rem", fontWeight: 500 }}>
            {isUpgrade ? "Upgrade Plan & Top Up" : "Build Custom Plan"}
          </h2>
          <span className="font-mono" style={{ fontSize: "0.74rem", color: "var(--slate-muted)" }}>
            {isUpgrade
              ? `${clientId || "Client"} · ${dailyFreeRemaining ?? 0}/${dailyFreeLimit ?? 5} free today · $${(creditsUsd ?? 0).toFixed(2)} balance`
              : "Check features to unlock · verified OxaPay crypto checkout"}
          </span>
        </div>
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="paper-btn"
            style={{ fontSize: "0.74rem", padding: "0.25rem 0.6rem" }}
            onClick={() =>
              setSelectedOffers(
                isUpgrade ? ALL_OFFER_IDS.filter((id) => !existingSet.has(id)) : [...ALL_OFFER_IDS]
              )
            }
          >
            Select All Remaining
          </button>
          <button
            type="button"
            className="paper-btn"
            style={{ fontSize: "0.74rem", padding: "0.25rem 0.6rem" }}
            onClick={() => setSelectedOffers([])}
          >
            Clear
          </button>
          {onClose && (
            <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.25rem 0.6rem" }} onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>

      {order && (
        <div
          className="slate-scope"
          style={{
            backgroundColor: "var(--slate)",
            color: "var(--ivory)",
            padding: "1.05rem 1.2rem",
            borderRadius: "0.8rem",
            border: "1px solid var(--border-slate)",
            display: "grid",
            gap: "0.6rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <span className="font-mono" style={{ fontSize: "0.76rem", color: "var(--mist)" }}>
              ORDER {order.orderId} · ${order.amountUsd.toFixed(2)} · {order.status.toUpperCase()}
            </span>
            <div style={{ display: "flex", gap: "0.4rem" }}>
              {order.status !== "paid" && (
                <button
                  type="button"
                  className="slate-btn"
                  style={{ padding: "0.22rem 0.6rem", fontSize: "0.74rem" }}
                  onClick={() => void pollOrderStatus(order.orderId, order.claimToken)}
                >
                  Check Payment
                </button>
              )}
              <button
                type="button"
                className="slate-btn"
                style={{ padding: "0.22rem 0.45rem" }}
                onClick={() => {
                  setOrder(null);
                  try {
                    sessionStorage.removeItem(PENDING_ORDER_KEY);
                  } catch {
                    // ignore
                  }
                }}
                aria-label="Dismiss order card"
              >
                <CloseIcon width={13} height={13} />
              </button>
            </div>
          </div>

          {order.status === "paid" && order.orderType === "upgrade" ? (
            <div style={{ fontSize: "0.86rem", color: "var(--mist)", fontWeight: 600 }}>
              Payment confirmed. Your account ({order.clientId || clientId}) access and balance have been updated.
            </div>
          ) : order.status === "paid" && order.passcode ? (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
              <div>
                <div style={{ fontSize: "0.74rem", color: "var(--mist)" }}>
                  Payment Confirmed {order.clientId ? `· Client ID: ${order.clientId}` : ""}
                </div>
                <div className="font-mono" style={{ fontSize: "1.2rem", fontWeight: 700, letterSpacing: "0.06em" }}>
                  {order.passcode}
                </div>
              </div>
              <div style={{ display: "flex", gap: "0.45rem" }}>
                <button
                  type="button"
                  className="slate-btn"
                  onClick={() => {
                    navigator.clipboard?.writeText(order.passcode!);
                    setCopiedCode(true);
                    setTimeout(() => setCopiedCode(false), 1200);
                  }}
                >
                  <CopyIcon width={13} height={13} />
                  <span>{copiedCode ? "Copied ✓" : "Copy"}</span>
                </button>
                {onUnlockWithPasscode && (
                  <button
                    type="button"
                    className="pine-submit-btn"
                    onClick={() => {
                      try {
                        sessionStorage.removeItem(PENDING_ORDER_KEY);
                      } catch {
                        // Ignore
                      }
                      onUnlockWithPasscode(order.passcode!);
                    }}
                  >
                    Unlock Now
                  </button>
                )}
              </div>
            </div>
          ) : order.payLink ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.6rem", flexWrap: "wrap" }}>
              <span style={{ fontSize: "0.82rem", color: "rgba(255,252,245,0.85)" }}>
                Complete payment in OxaPay, then click Check Payment.
              </span>
              <a
                href={order.payLink}
                target="_blank"
                rel="noopener noreferrer"
                className="slate-btn"
                style={{ textDecoration: "none" }}
              >
                Open OxaPay Checkout ↗
              </a>
            </div>
          ) : null}
        </div>
      )}

      <form onSubmit={handleCheckout} style={{ display: "grid", gap: "1rem" }}>
        {!isUpgrade && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "0.75rem" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, marginBlockEnd: "0.3rem" }}>
                Full Name *
              </label>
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
              <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, marginBlockEnd: "0.3rem" }}>
                Email Address *
              </label>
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
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "0.55rem" }}>
          {OFFER_CATALOG.map((offer) => {
            const owned = isUpgrade && existingSet.has(offer.id);
            const checked = owned || selectedOffers.includes(offer.id);
            return (
              <label
                key={offer.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.5rem",
                  padding: "0.6rem 0.75rem",
                  borderRadius: "0.6rem",
                  border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)",
                  backgroundColor: owned
                    ? "rgba(46, 68, 61, 0.14)"
                    : checked
                      ? "rgba(46, 68, 61, 0.08)"
                      : "var(--paper)",
                  cursor: owned ? "default" : "pointer",
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: "0.5rem", minInlineSize: 0 }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={owned}
                    onChange={() => toggleOffer(offer.id)}
                    style={{ accentColor: "var(--pine)", inlineSize: "16px", blockSize: "16px", flexShrink: 0 }}
                  />
                  <span>
                    <strong style={{ display: "block", fontSize: "0.82rem" }}>{offer.label}</strong>
                    <span style={{ fontSize: "0.7rem", color: "var(--slate-muted)" }}>{offer.shortDesc}</span>
                  </span>
                </span>
                <span className="font-mono tabular-nums" style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--pine)", flexShrink: 0 }}>
                  {owned ? "Unlocked" : `+$${offer.priceUsd}`}
                </span>
              </label>
            );
          })}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.75rem", alignItems: "end" }}>
          <div>
            <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, marginBlockEnd: "0.3rem" }}>
              {isUpgrade ? "Top-Up Balance Credits (USD)" : "Extra Search Credits (USD)"}
            </label>
            <input
              type="number"
              min={0}
              step="0.5"
              className="ivory-input font-mono"
              placeholder="0.00 (optional)"
              value={extraAmountText}
              onChange={(e) => setExtraAmountText(e.target.value)}
            />
          </div>

          {!isUpgrade && (
            <HumanCheck
              siteKey={turnstileSiteKey}
              action="checkout"
              resetSignal={captchaReset}
              onProofChange={setHumanProof}
            />
          )}
        </div>

        {errorMsg && (
          <p role="alert" style={{ margin: 0, fontSize: "0.84rem", fontWeight: 600, color: "var(--slate)" }}>
            {errorMsg}
          </p>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", paddingBlockStart: "0.5rem", borderBlockStart: "1px solid var(--border-paper)" }}>
          <div>
            <span style={{ fontSize: "0.74rem", color: "var(--slate-muted)", display: "block" }}>
              {isUpgrade
                ? `Adding ${newlySelected.length} module(s) + $${extraNum.toFixed(2)} top-up`
                : `Total (${newlySelected.length} modules · max 2 concurrent logins)`}
            </span>
            <strong className="font-serif tabular-nums" style={{ fontSize: "1.55rem", color: "var(--pine)" }}>
              ${totalUsd.toFixed(2)} USD
            </strong>
          </div>

          <button
            type="submit"
            className="pine-submit-btn"
            disabled={creating || totalUsd < 1 || !oxapayReady}
          >
            <SearchIcon width={15} height={15} />
            <span>
              {!oxapayReady
                ? "Crypto checkout temporarily unavailable"
                : creating
                  ? "Creating Invoice..."
                  : `Checkout $${totalUsd.toFixed(2)} via OxaPay`}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
