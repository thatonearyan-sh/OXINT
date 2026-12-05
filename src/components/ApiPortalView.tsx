"use client";

import { userFacingError } from "@/lib/user-facing-error";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ALL_OFFER_IDS,
  API_RATE_LIMIT_WINDOWS,
  API_UNLIMITED_PLANS,
  type ApiUnlimitedPlanId,
  creditsToApproxSearches,
  METERED_API_KEY_FEE_USD,
  OFFER_CATALOG,
  type OfferId,
} from "@/lib/offers";
import { LayersIcon, SearchIcon } from "./Icons";

import { ApiKeyControls } from "./ApiKeyControls";
import "./developer-api.css";
import { OneTimeSecretsDialog } from "./OneTimeSecretsDialog";

interface ApiKeyItem {
  allowedIps?: string[];
  allowedOrigins?: string[];
  monthlySpendLimitUsd?: number | null;
  creditBalanceUsd?: number | null;
  billingMode?: "prepaid" | "unlimited" | "account_wallet";
  runtimeStatus?: string;
  status?: string;
  statusReason?: string | null;
  webhookUrl?: string | null;
  id: string;
  name: string;
  keyPreview: string;
  keyType: "metered" | "unlimited";
  allowedOffers: OfferId[];
  active: boolean;
  planDurationId?: ApiUnlimitedPlanId | null;
  expiresAt: string | null;
  totalRequests: number;
  totalSpentUsd: number;
  lastUsedAt: string | null;
  createdAt: string;
}

interface ApiPortalViewProps {
  authenticated: boolean;
  role: "anon" | "root" | "std" | "key";
  clientId?: string;
  creditsUsd: number | null;
  freeApiKeySlots: number;
  allowedOffers: OfferId[];
}

export function ApiPortalView({
  authenticated,
  role,
  clientId,
  creditsUsd,
  freeApiKeySlots,
  allowedOffers,
}: ApiPortalViewProps) {
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [slotsLeft, setSlotsLeft] = useState(freeApiKeySlots);
  const [loading, setLoading] = useState(authenticated);
  const [minting, setMinting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<OfferId[]>(() =>
    role === "key" && allowedOffers.length > 0
      ? allowedOffers.slice(0, 4)
      : ["email", "phone", "identity"]
  );
  const [revealedSecret, setRevealedSecret] = useState<{ name: string; secret: string } | null>(null);
  const [readyOrders, setReadyOrders] = useState<{orderId:string;name:string;expiresAt:string|null}[]>([]);

  const [unlimitedPlanId, setUnlimitedPlanId] = useState<ApiUnlimitedPlanId>("api_3m");
  const [unlimitedScopes, setUnlimitedScopes] = useState<OfferId[]>([...ALL_OFFER_IDS]);

  const loadKeys = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/keys", { cache: "no-store" });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        keys?: ApiKeyItem[];
        freeApiKeySlots?: number;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(userFacingError(data.error, "Could not load API keys.", res.status));
        return;
      }
      setKeys(data.keys || []);
      if (typeof data.freeApiKeySlots === "number") setSlotsLeft(data.freeApiKeySlots);
      if (role === "key") {
        const pending = await fetch("/api/keys/claim", { cache: "no-store" });
        const value = await pending.json() as {ok?:boolean;orders?:{orderId:string;name:string;expiresAt:string|null}[]};
        if (pending.ok && value.ok) setReadyOrders(value.orders || []);
      }
    } catch {
      setErrorMsg("Network error loading API keys.");
    } finally {
      setLoading(false);
    }
  }, [authenticated, role]);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const accountOfferSet = new Set(role === "key" ? allowedOffers : ALL_OFFER_IDS);

  async function handleMintMetered(e: React.FormEvent) {
    e.preventDefault();
    if (selectedScopes.length === 0) {
      setErrorMsg("Select at least one service scope checkbox.");
      return;
    }
    setMinting(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: keyName.trim() || "OXINT API Key",
          allowedOffers: selectedScopes,
          keyType: "metered",
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        apiKey?: ApiKeyItem;
        secret?: string;
        feePaidUsd?: number;
      };
      if (!res.ok || !data.ok || !data.secret) {
        setErrorMsg(userFacingError(data.error, "Unable to mint API key.", res.status));
        return;
      }
      setRevealedSecret({ name: data.apiKey?.name || "OXINT API Key", secret: data.secret });
      setKeyName("");
      setNotice(
        data.feePaidUsd === 0 && slotsLeft > 0
          ? "Minted using your included API key slot."
          : `Minted ($${(data.feePaidUsd ?? METERED_API_KEY_FEE_USD).toFixed(2)} deducted).`
      );
      await loadKeys();
    } catch {
      setErrorMsg("Network error generating key.");
    } finally {
      setMinting(false);
    }
  }

  async function patchKey(apiKeyId: string, body: Record<string, unknown>, msg: string) {
    setErrorMsg(null);
    const res = await fetch("/api/keys", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKeyId, ...body }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string; rotatedSecret?: string; webhookSigningSecret?: string; apiKey?: ApiKeyItem };
    if (!res.ok || !data.ok) {
      setErrorMsg(userFacingError(data.error, "Key update failed.", res.status));
      return;
    }
    if (data.rotatedSecret) {
      setRevealedSecret({ name: data.apiKey?.name || "Rotated Key", secret: data.rotatedSecret });
    }
    if (data.webhookSigningSecret) setRevealedSecret({ name: "Webhook signing secret", secret: data.webhookSigningSecret });
    setNotice(msg);
    await loadKeys();
  }

  async function deleteKey(apiKeyId: string) {
    setErrorMsg(null);
    const res = await fetch("/api/keys", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKeyId }),
    });
    if (!res.ok) {
      setErrorMsg("Failed to revoke API key.");
      return;
    }
    setNotice("API key revoked permanently.");
    await loadKeys();
  }

  async function mutate(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try { await work(); } catch { setErrorMsg("Could not update the key. Check your connection and refresh."); }
    finally { locked.current = false; setBusy(false); }
  }

  return (
    <section className="paper-scope developer-api" style={{ padding: "2.25rem max(1rem, 3%) 4rem" }}>
      <div style={{ gridTemplateColumns: "minmax(0,1fr)", maxInlineSize: "1260px", marginInline: "auto", display: "grid", gap: "1.65rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
              <LayersIcon width={20} height={20} style={{ color: "var(--pine)" }} />
              <h1 style={{ margin: 0, fontSize: "clamp(1.6rem, 3vw, 2.15rem)", fontWeight: 500 }}>
                Developer &amp; Reseller API Studio
              </h1>
            </div>
            <span className="font-mono" style={{ fontSize: "0.75rem", color: "var(--slate-muted)" }}>
              4-Window Rate Protection: {API_RATE_LIMIT_WINDOWS.perSecond}/s · {API_RATE_LIMIT_WINDOWS.perMinute}/m · {API_RATE_LIMIT_WINDOWS.perHour}/h · {API_RATE_LIMIT_WINDOWS.perDay.toLocaleString()}/24h
            </span>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <Link href="/api-docs" className="paper-btn" style={{ textDecoration: "none" }}>
              Read API Docs v1
            </Link>
            <Link href="/pricing#api" className="pine-submit-btn" style={{ textDecoration: "none" }}>
              API Pricing
            </Link>
          </div>
        </div>

        {!authenticated ? (
          <div className="ivory-card" style={{ padding: "2rem", textAlign: "center", display: "grid", gap: "0.9rem", maxInlineSize: "620px", marginInline: "auto" }}>
            <h2 style={{ margin: 0, fontSize: "1.45rem", fontWeight: 500 }}>
              Generate &amp; Resell Your Own OSINT API Keys
            </h2>
            <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--slate-muted)", lineHeight: 1.55 }}>
              Sign in or create an account to mint Metered <code className="font-mono">ox_live_...</code> API keys ($1 creation, $0.0133/lookup = 750 searches/$10) or launch an Unlimited API key.
            </p>
            <div style={{ display: "flex", justifyContent: "center", gap: "0.65rem", flexWrap: "wrap" }}>
              <Link href="/?next=/api-access" prefetch={false} className="pine-submit-btn" style={{ textDecoration: "none" }}>
                Sign In / Register →
              </Link>
              <Link href="/checkout?kind=api_unlimited&plan=api_3m" prefetch={false} className="paper-btn" style={{ textDecoration: "none" }}>
                Buy Unlimited API ($40–$199)
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Account Summary Banner */}
            <div className="ivory-card" style={{ padding: "1.1rem 1.35rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.85rem" }}>
              <div className="font-mono" style={{ display: "flex", gap: "1rem", flexWrap: "wrap", fontSize: "0.8rem" }}>
                <span>Client: <strong>{clientId || "SYSTEM"}</strong></span>
                <span style={{ color: "var(--pine)", fontWeight: 700 }}>
                  Balance: {creditsUsd === null ? "Unlimited" : `$${creditsUsd.toFixed(4)} (~${creditsToApproxSearches(creditsUsd).toLocaleString()} searches)`}
                </span>
                <span>Free Key Slots: <strong>{slotsLeft}</strong></span>
              </div>
              <Link href="/checkout?kind=topup&amount=15" className="paper-btn" style={{ textDecoration: "none", fontSize: "0.78rem" }}>
                + Top Up Balance (+10% Bonus ≥$15)
              </Link>
            </div>

            {errorMsg && (
              <div className="ivory-card" role="alert" style={{ padding: "0.9rem 1.1rem", borderColor: "var(--slate)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <span style={{ fontWeight: 600, fontSize: "0.88rem" }}>{errorMsg}</span>
                <button type="button" className="paper-btn" onClick={() => setErrorMsg(null)}>Dismiss</button>
              </div>
            )}

            {notice && (
              <div role="status" className="ivory-card" style={{ padding: "0.8rem 1.1rem", borderColor: "var(--pine)", color: "var(--pine)", fontWeight: 600, fontSize: "0.86rem" }}>
                {notice}
              </div>
            )}

            {revealedSecret && <OneTimeSecretsDialog data={{title: `Save your API key`, entries:[{label:revealedSecret.name,value:revealedSecret.secret}]}} onClose={()=>setRevealedSecret(null)} />}
            {readyOrders.length > 0 && <div className="ivory-card" style={{padding:"1.2rem",display:"grid",gap:".8rem"}}><h2 style={{margin:0}}>Your purchased API keys</h2><p style={{margin:0}}>Claim each key while signed in. Its term begins on payment. Copy it when shown; it cannot be revealed again. If you lose it, rotate it in API Studio.</p>{readyOrders.map(order=><div key={order.orderId} style={{display:"flex",gap:"1rem",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap"}}><span>{order.name} · {order.orderId}{order.expiresAt ? ` · expires ${new Date(order.expiresAt).toISOString().replace("T", " ").slice(0, 16)} UTC` : ""}</span><button type="button" className="paper-btn" disabled={busy} onClick={()=>void mutate(async()=>{const res=await fetch('/api/keys/claim',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({orderId:order.orderId})});const data=await res.json();if(!res.ok||!data.ok||!data.secret){setErrorMsg(userFacingError(data.error,'Could not claim your API key.',res.status));return;}setRevealedSecret({name:data.apiKey?.name||order.name,secret:data.secret});await loadKeys();})}>Claim API key</button></div>)}</div>}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))", gap: "1.25rem", alignItems: "start" }}>
              {/* Card 1: Metered Key ($1 / Free Slot) */}
              <form className="ivory-card" onSubmit={handleMintMetered} style={{ padding: "1.35rem", display: "grid", gap: "0.95rem" }}>
                <div>
                  <strong style={{ fontSize: "1.08rem" }}>Create Metered API Key</strong>
                  <span style={{ display: "block", fontSize: "0.78rem", color: "var(--slate-muted)" }}>
                    {slotsLeft > 0
                      ? `Uses 1 of ${slotsLeft} free API slot(s) · deducts searches from account balance ($10 = 750 lookups).`
                      : `Creation fee: $${METERED_API_KEY_FEE_USD.toFixed(2)} from account balance · pay-per-query on unlocked scopes.`}
                  </span>
                </div>

                <div>
                  <label htmlFor="api-key-name" style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>Key Name</label>
                  <input
                    type="text"
                    className="ivory-input"
                    id="api-key-name" placeholder="e.g. Reporting service"
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                  />
                </div>

                <div>
                  <span style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.4rem" }}>
                    Endpoint Scopes ({selectedScopes.length} selected)
                  </span>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 155px), 1fr))", gap: "0.42rem" }}>
                    {OFFER_CATALOG.map((offer) => {
                      const unlockedOnAcct = accountOfferSet.has(offer.id);
                      const checked = selectedScopes.includes(offer.id) && unlockedOnAcct;
                      return (
                        <label
                          key={offer.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.42rem",
                            padding: "0.42rem 0.55rem",
                            borderRadius: "0.45rem",
                            border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)",
                            backgroundColor: !unlockedOnAcct ? "rgba(35,52,64,0.04)" : checked ? "rgba(46,68,61,0.08)" : "var(--paper)",
                            fontSize: "0.76rem",
                            opacity: unlockedOnAcct ? 1 : 0.55,
                            cursor: unlockedOnAcct ? "pointer" : "not-allowed",
                          }}
                        >
                          <input
                            type="checkbox"
                            disabled={!unlockedOnAcct}
                            checked={checked}
                            onChange={() =>
                              setSelectedScopes((prev) =>
                                prev.includes(offer.id) ? prev.filter((x) => x !== offer.id) : [...prev, offer.id]
                              )
                            }
                            style={{ accentColor: "var(--pine)" }}
                          />
                          <span>{offer.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <button type="submit" className="pine-submit-btn" disabled={minting}>
                  <SearchIcon width={15} height={15} />
                  <span>
                    {minting
                      ? "Generating..."
                      : slotsLeft > 0
                        ? "Mint API Key (Free Slot)"
                        : `Mint Metered API Key ($${METERED_API_KEY_FEE_USD.toFixed(2)})`}
                  </span>
                </button>
              </form>

              {/* Card 2: Unlimited API Key Checkout Builder */}
              <div className="ivory-card" style={{ padding: "1.35rem", display: "grid", gap: "0.95rem" }}>
                <div>
                  <strong style={{ fontSize: "1.08rem" }}>Buy Unlimited API Key (Zero Per-Call Cost)</strong>
                  <span style={{ display: "block", fontSize: "0.78rem", color: "var(--slate-muted)" }}>
                    3 req/s · 120 req/m · 600 req/h · 4,500 req/24h across selected endpoints.
                  </span>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 120px), 1fr))", gap: "0.45rem" }}>
                  {API_UNLIMITED_PLANS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={unlimitedPlanId === p.id ? "pine-submit-btn" : "paper-btn"}
                      style={{ padding: "0.55rem 0.65rem", display: "grid", gap: "0.1rem", textAlign: "left" }}
                      onClick={() => setUnlimitedPlanId(p.id)}
                    >
                      <span style={{ fontSize: "0.78rem", fontWeight: 700 }}>{p.durationLabel}</span>
                      <span className="font-mono" style={{ fontSize: "0.9rem" }}>${p.priceUsd}</span>
                    </button>
                  ))}
                </div>

                <div>
                  <span style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.4rem" }}>
                    Unlimited API Scopes ({unlimitedScopes.length}/{OFFER_CATALOG.length})
                  </span>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 155px), 1fr))", gap: "0.42rem" }}>
                    {OFFER_CATALOG.map((offer) => {
                      const checked = unlimitedScopes.includes(offer.id);
                      return (
                        <label
                          key={offer.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.42rem",
                            padding: "0.42rem 0.55rem",
                            borderRadius: "0.45rem",
                            border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)",
                            backgroundColor: checked ? "rgba(46,68,61,0.08)" : "var(--paper)",
                            fontSize: "0.76rem",
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setUnlimitedScopes((prev) =>
                                prev.includes(offer.id) ? prev.filter((x) => x !== offer.id) : [...prev, offer.id]
                              )
                            }
                            style={{ accentColor: "var(--pine)" }}
                          />
                          <span>{offer.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <Link
                  href={`/checkout?kind=api_unlimited&plan=${unlimitedPlanId}&offers=${encodeURIComponent(unlimitedScopes.join(","))}`}
                  className="pine-submit-btn"
                  style={{ textDecoration: "none", textAlign: "center" }}
                >
                  Continue to OxaPay Checkout →
                </Link>
              </div>
            </div>

            {/* Active API Keys List */}
            <div className="ivory-card" style={{ padding: "1.35rem", display: "grid", gap: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h2 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 500 }}>Your API Keys ({keys.length})</h2>
                <button type="button" className="paper-btn" onClick={() => void loadKeys()}>Refresh</button>
              </div>

              {loading && keys.length === 0 ? (
                <p style={{ margin: 0, color: "var(--slate-muted)" }}>Loading keys...</p>
              ) : keys.length === 0 ? (
                <p style={{ margin: 0, color: "var(--slate-muted)" }}>No API keys minted yet. Create one above.</p>
              ) : (
                <div style={{ display: "grid", gap: "0.7rem" }}>
                  {keys.map((k) => (
                    <article key={k.id} style={{ padding: "0.95rem 1.05rem", borderRadius: "0.7rem", border: "1px solid var(--border-paper)", backgroundColor: "var(--paper)", display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.65rem" }}>
                      <div style={{ display: "grid", gap: "0.3rem" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                          <strong>{k.name}</strong>
                          <code className="font-mono" style={{ fontSize: "0.75rem", padding: "0.12rem 0.45rem", borderRadius: "0.35rem", backgroundColor: "var(--ivory)", border: "1px solid var(--border-paper)" }}>
                            {k.keyPreview}
                          </code>
                          <span className="font-mono" style={{ fontSize: "0.7rem", fontWeight: 700, padding: "0.1rem 0.45rem", borderRadius: "999px", backgroundColor: k.keyType === "unlimited" ? "var(--slate)" : "rgba(46,68,61,0.14)", color: k.keyType === "unlimited" ? "var(--mist)" : "var(--pine)" }}>
                            {k.billingMode === "prepaid" ? `PREPAID $${Number(k.creditBalanceUsd ?? 0).toFixed(4)}` : k.keyType.toUpperCase()}
                          </span>
                          <span style={{ fontSize: "0.72rem", fontWeight: 700, color: (k.runtimeStatus || (k.active ? "active" : "paused")) === "active" ? "var(--pine)" : "#8C3027" }}>
                            {(k.runtimeStatus || (k.active ? "active" : "paused")).replace(/_/g, " ").toUpperCase()}
                          </span>
                          {k.statusReason && <span style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>({k.statusReason})</span>}
                        </div>
                        <div className="font-mono" style={{ fontSize: "0.73rem", color: "var(--slate-muted)", display: "flex", gap: "0.85rem", flexWrap: "wrap" }}>
                          <span>Requests: {k.totalRequests}</span>
                          <span>Spent: ${k.totalSpentUsd.toFixed(4)}</span>
                          {k.expiresAt && <span>Expires: {new Date(k.expiresAt).toLocaleDateString()}</span>}
                        </div>
                        <div className="entity-chip-wrap">
                          {k.allowedOffers.map((o) => (
                            <span key={o} className="entity-chip" style={{ fontSize: "0.68rem", padding: "0.1rem 0.4rem" }}>
                              {o}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                        <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.26rem 0.55rem" }} disabled={busy} onClick={() => { if (window.confirm("Rotate this API key? Its current secret will stop working.")) void mutate(() => patchKey(k.id, { rotateSecret: true }, "API secret rotated.")); }}>
                          Rotate
                        </button>
                        <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.26rem 0.55rem" }} disabled={busy || k.status === "suspended"} onClick={() => { if (!k.active || window.confirm("Pause API access for this key?")) void mutate(() => patchKey(k.id, { active: !k.active }, k.active ? "Key paused." : "Key resumed.")); }}>
                          {k.status === "suspended" ? "Suspended" : k.active ? "Pause" : "Resume"}
                        </button>
                        <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.26rem 0.55rem" }} disabled={busy} onClick={() => { if (window.confirm("Permanently revoke this API key? This cannot be undone.")) void mutate(() => deleteKey(k.id)); }}>
                          Revoke
                        </button>
                      </div>
                      <ApiKeyControls key={JSON.stringify([k.allowedOffers,k.allowedIps,k.allowedOrigins,k.monthlySpendLimitUsd,k.webhookUrl])} item={k} entitled={accountOfferSet} busy={busy} save={(patch,msg) => mutate(() => patchKey(k.id, patch, msg))}/>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
