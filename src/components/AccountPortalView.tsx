"use client";

import { userFacingError } from "@/lib/user-facing-error";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { creditsToApproxSearches, OFFER_CATALOG, type OfferId } from "@/lib/offers";

interface AccountPayload {
  account: {
    role: string;
    clientId?: string;
    fullName?: string;
    email?: string;
    planTier?: string;
    passType?: string;
    passActive?: boolean;
    passExpiresAt?: string | null;
    maxQueryLimit?: number;
    maxBatchSize?: number;
    freeApiKeySlots?: number;
    creditsUsd: number | null;
    dailyFreeRemaining: number | null;
    dailyFreeEffectiveLimit: number | null;
    allowedOffers: OfferId[];
  };
  sessions: {
    sessionId: string;
    isCurrent: boolean;
    ipHash: string;
    userAgentShort: string;
    createdAt: string;
    lastSeenAt: string;
  }[];
  apiKeysCount: number;
  orders: {
    orderId: string;
    orderType: string;
    purchaseKind: string;
    planId: string | null;
    amountUsd: number;
    bonusUsd: number;
    creditedUsd: number;
    status: string;
    payLink: string | null;
    createdAt: string;
  }[];
}

export function AccountPortalView({ authenticated }: { authenticated: boolean }) {
  const [data, setData] = useState<AccountPayload | null>(null);
  const [loading, setLoading] = useState(authenticated);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAccount = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/account", { cache: "no-store" });
      const json = (await res.json()) as { ok?: boolean; error?: string } & Partial<AccountPayload>;
      if (!res.ok || !json.ok || !json.account) {
        setErrorMsg(userFacingError(json.error, "Unable to load account details.", res.status));
        return;
      }
      setData({
        account: json.account,
        sessions: json.sessions || [],
        apiKeysCount: json.apiKeysCount ?? 0,
        orders: json.orders || [],
      });
    } catch {
      setErrorMsg("Network error loading account.");
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  async function kickOtherSession(sessionId: string) {
    setErrorMsg(null);
    setNotice(null);
    const res = await fetch("/api/account", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    if (!res.ok) {
      setErrorMsg("Failed to sign out device.");
      return;
    }
    setNotice("Device signed out.");
    await loadAccount();
  }

  if (!authenticated) {
    return (
      <section className="paper-scope" style={{ padding: "2.5rem max(1rem, 3%) 4rem" }}>
        <div className="ivory-card" style={{ maxInlineSize: "560px", marginInline: "auto", padding: "2rem", textAlign: "center", display: "grid", gap: "0.9rem" }}>
          <h1 style={{ margin: 0, fontSize: "1.75rem", fontWeight: 500 }}>Your Account Workspace</h1>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.92rem", lineHeight: 1.55 }}>
            Sign in with your passcode or create a free account (5 searches/day) to check your wallet balance, active pass expiry, logged-in devices, and OxaPay orders.
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: "0.6rem", flexWrap: "wrap" }}>
            <Link href="/?next=/account" prefetch={false} className="pine-submit-btn" style={{ textDecoration: "none" }}>
              Sign In →
            </Link>
            <Link href="/?signup=1&next=/account" prefetch={false} className="paper-btn" style={{ textDecoration: "none" }}>
              Free Account (5/day)
            </Link>
            <Link href="/pricing" className="paper-btn" style={{ textDecoration: "none" }}>
              View Plans &amp; Passes
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const acct = data?.account;
  const approxLeft = acct && acct.creditsUsd !== null ? creditsToApproxSearches(acct.creditsUsd) : null;

  return (
    <section className="paper-scope" style={{ padding: "2.25rem max(1rem, 3%) 4rem" }}>
      <div style={{ maxInlineSize: "1180px", marginInline: "auto", display: "grid", gap: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
          <div>
            <span className="font-mono" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--pine)", textTransform: "uppercase" }}>
              CLIENT ACCOUNT · {acct?.clientId || "..."}
            </span>
            <h1 style={{ margin: "0.2rem 0 0", fontSize: "clamp(1.65rem, 3vw, 2.2rem)", fontWeight: 500 }}>
              {acct?.fullName || "Account Overview"}
            </h1>
            {acct?.email && (
              <span className="font-mono" style={{ fontSize: "0.8rem", color: "var(--slate-muted)" }}>
                {acct.email}
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <Link href="/checkout?kind=topup" className="pine-submit-btn" style={{ textDecoration: "none" }}>
              Top Up (+10% on $15+)
            </Link>
            <Link href="/pricing" className="paper-btn" style={{ textDecoration: "none" }}>
              Upgrade Plan
            </Link>
            <button type="button" className="paper-btn" onClick={() => void loadAccount()}>
              Refresh
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="ivory-card" role="alert" style={{ padding: "0.85rem 1.1rem", borderColor: "var(--slate)", fontWeight: 600 }}>
            {errorMsg}
          </div>
        )}
        {notice && (
          <div className="ivory-card" style={{ padding: "0.85rem 1.1rem", borderColor: "var(--pine)", color: "var(--pine)", fontWeight: 600 }}>
            {notice}
          </div>
        )}

        {loading && !data ? (
          <div className="ivory-card" style={{ padding: "1.5rem", color: "var(--slate-muted)" }}>
            Loading account overview...
          </div>
        ) : acct ? (
          <>
            {/* Summary Strip */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))", gap: "0.85rem" }}>
              <div className="ivory-card" style={{ padding: "1.1rem 1.2rem" }}>
                <div className="font-mono" style={{ fontSize: "0.7rem", color: "var(--slate-muted)", textTransform: "uppercase" }}>Plan / Pass</div>
                <strong style={{ display: "block", fontSize: "1.2rem", marginBlockStart: "0.25rem", color: "var(--slate)" }}>
                  {acct.passActive ? `${acct.passType?.toUpperCase()} PASS` : acct.planTier?.toUpperCase() || "FREE"}
                </strong>
                <span className="font-mono" style={{ fontSize: "0.74rem", color: "var(--pine)" }}>
                  {acct.passExpiresAt ? `Expires ${new Date(acct.passExpiresAt).toLocaleDateString()}` : acct.passType === "lifetime" ? "Never expires" : "Standard tier"}
                </span>
              </div>

              <div className="ivory-card" style={{ padding: "1.1rem 1.2rem" }}>
                <div className="font-mono" style={{ fontSize: "0.7rem", color: "var(--slate-muted)", textTransform: "uppercase" }}>Wallet Balance</div>
                <strong className="font-serif tabular-nums" style={{ display: "block", fontSize: "1.55rem", fontWeight: 500, color: "var(--pine)" }}>
                  {acct.creditsUsd === null ? "Unlimited" : `$${acct.creditsUsd.toFixed(2)}`}
                </strong>
                <span className="font-mono" style={{ fontSize: "0.74rem", color: "var(--slate-muted)" }}>
                  {approxLeft !== null ? `~${approxLeft.toLocaleString()} searches remaining` : "Unrestricted access"}
                </span>
              </div>

              <div className="ivory-card" style={{ padding: "1.1rem 1.2rem" }}>
                <div className="font-mono" style={{ fontSize: "0.7rem", color: "var(--slate-muted)", textTransform: "uppercase" }}>Daily Free Quota</div>
                <strong className="font-serif tabular-nums" style={{ display: "block", fontSize: "1.55rem", fontWeight: 500 }}>
                  {acct.dailyFreeRemaining !== null && acct.dailyFreeEffectiveLimit !== null
                    ? `${acct.dailyFreeRemaining} / ${acct.dailyFreeEffectiveLimit}`
                    : "∞"}
                </strong>
                <span className="font-mono" style={{ fontSize: "0.74rem", color: "var(--slate-muted)" }}>
                  Max limit {(acct.maxQueryLimit ?? 100).toLocaleString()} · Batch {acct.maxBatchSize ?? 1}x
                </span>
              </div>

              <div className="ivory-card" style={{ padding: "1.1rem 1.2rem" }}>
                <div className="font-mono" style={{ fontSize: "0.7rem", color: "var(--slate-muted)", textTransform: "uppercase" }}>API &amp; Slots</div>
                <strong className="font-serif tabular-nums" style={{ display: "block", fontSize: "1.55rem", fontWeight: 500 }}>
                  {data?.apiKeysCount ?? 0} keys
                </strong>
                <Link href="/api-access" style={{ fontSize: "0.75rem", color: "var(--pine)", fontWeight: 600, textDecoration: "none" }}>
                  {acct.freeApiKeySlots ? `${acct.freeApiKeySlots} free slot(s) left →` : "Open API Studio →"}
                </Link>
              </div>
            </div>

            {/* Unlocked Modules */}
            <div className="ivory-card" style={{ padding: "1.2rem 1.3rem", display: "grid", gap: "0.65rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
                <strong style={{ fontSize: "1.02rem" }}>Unlocked Scopes ({acct.allowedOffers.length}/{OFFER_CATALOG.length})</strong>
                <Link href="/pricing" style={{ fontSize: "0.8rem", color: "var(--pine)", fontWeight: 600, textDecoration: "none" }}>
                  Unlock Batch &amp; Exports →
                </Link>
              </div>
              <div className="entity-chip-wrap">
                {OFFER_CATALOG.map((o) => {
                  const has = acct.allowedOffers.includes(o.id);
                  return (
                    <span
                      key={o.id}
                      className="entity-chip"
                      style={{
                        borderColor: has ? "var(--pine)" : undefined,
                        backgroundColor: has ? "rgba(46, 68, 61, 0.1)" : undefined,
                        opacity: has ? 1 : 0.48,
                      }}
                    >
                      <span>{has ? "✓" : "🔒"}</span>
                      <span>{o.label}</span>
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Active Device Sessions */}
            <div className="ivory-card" style={{ padding: "1.2rem 1.3rem", display: "grid", gap: "0.75rem" }}>
              <strong style={{ fontSize: "1.05rem" }}>Active Logged-In Devices ({data?.sessions.length ?? 0})</strong>
              {!data || data.sessions.length === 0 ? (
                <span style={{ fontSize: "0.84rem", color: "var(--slate-muted)" }}>Only current session active.</span>
              ) : (
                <div style={{ display: "grid", gap: "0.45rem" }}>
                  {data.sessions.map((s) => (
                    <div
                      key={s.sessionId}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: "0.5rem",
                        padding: "0.6rem 0.85rem",
                        borderRadius: "0.55rem",
                        backgroundColor: "var(--paper)",
                        border: s.isCurrent ? "1px solid var(--pine)" : "1px solid var(--border-paper)",
                      }}
                    >
                      <span className="font-mono" style={{ fontSize: "0.75rem" }}>
                        {s.isCurrent ? "THIS DEVICE · " : ""}
                        IP {s.ipHash} · {s.userAgentShort} · Last seen {new Date(s.lastSeenAt).toLocaleString()}
                      </span>
                      {!s.isCurrent && (
                        <button
                          type="button"
                          className="paper-btn"
                          style={{ fontSize: "0.73rem", padding: "0.22rem 0.55rem" }}
                          onClick={() => void kickOtherSession(s.sessionId)}
                        >
                          Sign Out Device
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Order History */}
            <div className="ivory-card" style={{ padding: "1.2rem 1.3rem", display: "grid", gap: "0.75rem" }}>
              <strong style={{ fontSize: "1.05rem" }}>Order &amp; Payment History ({data?.orders.length ?? 0})</strong>
              {!data || data.orders.length === 0 ? (
                <span style={{ fontSize: "0.84rem", color: "var(--slate-muted)" }}>No payment orders yet.</span>
              ) : (
                <div className="table-scroll">
                  <table className="ledger-table">
                    <thead>
                      <tr><th>Order ID</th><th>Type</th><th>Plan</th><th>Paid</th><th>Credited</th><th>Status</th><th>Date</th></tr>
                    </thead>
                    <tbody>
                      {data.orders.map((ord) => (
                        <tr key={ord.orderId}>
                          <td className="font-mono">{ord.orderId}</td>
                          <td className="font-mono">{ord.purchaseKind}</td>
                          <td className="font-mono">{ord.planId || "—"}</td>
                          <td className="font-mono">${ord.amountUsd.toFixed(2)}</td>
                          <td className="font-mono">${ord.creditedUsd.toFixed(2)}</td>
                          <td>
                            {ord.status === "pending" && ord.payLink ? (
                              <a href={ord.payLink} target="_blank" rel="noopener noreferrer" style={{ color: "var(--pine)", fontWeight: 700 }}>
                                Pending · Pay ↗
                              </a>
                            ) : (
                              <span className="font-mono" style={{ fontWeight: 700, color: ord.status === "paid" ? "var(--pine)" : "var(--slate-muted)" }}>
                                {ord.status}
                              </span>
                            )}
                          </td>
                          <td className="font-mono">{ord.createdAt ? new Date(ord.createdAt).toLocaleDateString() : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
