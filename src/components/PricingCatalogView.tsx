"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ALL_OFFER_IDS,
  API_RATE_LIMIT_WINDOWS,
  API_UNLIMITED_PLANS,
  computeOffersTotalUsd,
  computeTopupBonus,
  creditsToApproxSearches,
  FREE_TIER_OFFERS,
  METERED_API_KEY_FEE_USD,
  OFFER_CATALOG,
  PACKAGE_PLANS,
  TIME_PASS_PLANS,
  type OfferId,
} from "@/lib/offers";


function PlanMoreDetails({ rows, name, price, description, href, action }: {
  rows: { label: string; value: string }[];
  name: string;
  price: string;
  description: string;
  href: string;
  action: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const animationRef = useRef<Animation | null>(null);
  const closingRef = useRef(false);
  const titleId = useId();

  function openDetails() {
    const dialog = dialogRef.current;
    const card = triggerRef.current?.closest<HTMLElement>(".pricing-plan-card");
    if (!dialog || dialog.open) return;
    const from = card?.getBoundingClientRect();
    dialog.showModal();
    if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = dialog.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    animationRef.current = dialog.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${Math.min(1, from.width / to.width)}, ${Math.min(1, from.height / to.height)})`, opacity: 0.35 },
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
    ], { duration: 520, easing: "cubic-bezier(.16, 1, .3, 1)" });
  }

  function closeDetails() {
    const dialog = dialogRef.current;
    if (!dialog?.open || closingRef.current) return;
    animationRef.current?.cancel();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dialog.close();
      return;
    }
    closingRef.current = true;
    const animation = dialog.animate([
      { opacity: 1, transform: "translateY(0) scale(1)" },
      { opacity: 0, transform: "translateY(12px) scale(.97)" },
    ], { duration: 190, easing: "ease-in", fill: "forwards" });
    animation.finished.catch(() => {}).then(() => {
      if (dialog.open) dialog.close();
      animation.cancel();
      closingRef.current = false;
    });
  }

  return <>
    <button ref={triggerRef} type="button" className="plan-details-trigger" aria-haspopup="dialog" onClick={openDetails}>
      <span>View plan details</span><span aria-hidden="true">↗</span>
    </button>
    <dialog className="plan-detail-dialog" ref={dialogRef} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); closeDetails(); }}
      onClick={(event) => { if (event.target === event.currentTarget) closeDetails(); }}>
      <div className="plan-detail-panel">
        <div className="plan-detail-header"><div><span className="plan-detail-eyebrow">OXINT / PLAN NOTES</span><h2 id={titleId}>{name}</h2></div><button type="button" className="plan-detail-close" aria-label="Close plan details" onClick={closeDetails}>×</button></div>
        <div className="plan-detail-lead"><strong className="plan-detail-price">{price}</strong><p className="plan-detail-intro">{description}</p></div>
        <div className="plan-detail-section-label">WHAT’S INCLUDED <span aria-hidden="true">↘</span></div>
        <dl className="plan-detail-rows">{rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>
        <Link href={href} prefetch={false} className="plan-detail-done">{action} <span aria-hidden="true">↗</span></Link>
      </div>
    </dialog>
  </>;
}

interface PricingCatalogViewProps {
  freeDailyLimit?: number;
  authenticated?: boolean;
  existingOffers?: OfferId[];
}

export function PricingCatalogView({
  freeDailyLimit = 5,
  authenticated = false,
  existingOffers = [],
}: PricingCatalogViewProps) {
  const [sectionTab, setSectionTab] = useState<"packs" | "passes" | "topup" | "api" | "custom">("packs");
  const [topupInput, setTopupInput] = useState("15");
  const [customOffers, setCustomOffers] = useState<OfferId[]>(["email", "phone", "identity"]);

  useEffect(() => {
    function syncFromHash() {
      const h = (window.location.hash || "").toLowerCase();
      if (h === "#passes") setSectionTab("passes");
      else if (h === "#topup") setSectionTab("topup");
      else if (h === "#api") setSectionTab("api");
      else if (h === "#custom") setSectionTab("custom");
    }
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  const ownedSet = useMemo(() => new Set(existingOffers), [existingOffers]);
  const parsedTopup = useMemo(() => {
    const n = Number(topupInput);
    return Number.isFinite(n) && n >= 0 ? Math.min(5000, n) : 0;
  }, [topupInput]);

  const topupCalc = useMemo(() => computeTopupBonus(parsedTopup), [parsedTopup]);
  const topupSearches = useMemo(
    () => creditsToApproxSearches(topupCalc.totalCreditedUsd),
    [topupCalc.totalCreditedUsd]
  );

  const customTotal = useMemo(() => {
    const unowned = authenticated ? customOffers.filter((id) => !ownedSet.has(id)) : customOffers;
    return computeOffersTotalUsd(unowned, 0);
  }, [customOffers, authenticated, ownedSet]);

  return (
    <section className="paper-scope field-pricing-catalog" style={{ padding: "2.25rem max(1rem, 3%) 4rem" }}>
      <div style={{ maxInlineSize: "1260px", marginInline: "auto", display: "grid", gap: "2rem" }}>
        {/* Header */}
        <div className="field-pricing-masthead" style={{ display: "grid", gap: "0.65rem" }}>
          <span
            className="font-mono"
            style={{
              fontSize: "0.74rem",
              fontWeight: 700,
              color: "var(--pine)",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
            }}
          >
            FIELD NOTES / PLANS & ACCESS
          </span>
          <h1 style={{ margin: 0, fontSize: "clamp(1.85rem, 4vw, 2.75rem)", fontWeight: 500, lineHeight: 1.15 }}>
            Choose your plan.
          </h1>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.96rem", lineHeight: 1.55 }}>
            Start with {freeDailyLimit} free searches a day. Compare packs, passes and API access.
          </p>

          {/* View Switcher */}
          <div
            className="paper-tab-bar"
            role="tablist"
            aria-label="Pricing categories"
            style={{ inlineSize: "fit-content", maxInlineSize: "100%", marginBlockStart: "1rem" }}
          >
            {[
              { id: "packs" as const, label: "Credit Packs" },
              { id: "passes" as const, label: "Passes ($14–$69)" },
              { id: "topup" as const, label: "Top-Ups (+10%)" },
              { id: "api" as const, label: "Developer API" },
              { id: "custom" as const, label: "Modules" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={sectionTab === t.id}
                className="paper-tab-btn"
                onClick={() => setSectionTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* 1. Credit Packs */}
        {(sectionTab === "packs" || sectionTab === "passes") && (
          <div style={{ display: "grid", gap: "1.25rem" }}>
            {sectionTab === "packs" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: "1rem", alignItems: "stretch" }}>
                {/* Free Explorer */}
                <article className="ivory-card pricing-plan-card" style={{ padding: "1.45rem", display: "grid", gap: "0.9rem", alignContent: "space-between" }}>
                  <div style={{ display: "grid", gap: "0.65rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <strong style={{ fontSize: "1.15rem" }}>Free Explorer</strong>
                      <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>Starter</span>
                    </div>
                    <div className="font-serif tabular-nums" style={{ fontSize: "2.15rem", fontWeight: 500, color: "var(--slate)" }}>
                      $0
                    </div>
                    <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--slate-muted)" }}>
                      Verify email + human check for instant free access every day.
                    </p>
                    <ul style={{ margin: 0, paddingInlineStart: "1.1rem", fontSize: "0.82rem", display: "grid", gap: "0.32rem", color: "var(--slate)" }}>
                      <li><strong>{freeDailyLimit}</strong> free lookups / day</li>
                      <li>Single search + PAN, IFSC, Pincode, IP &amp; DNS</li>
                      <li style={{ color: "var(--slate-muted)" }}>Depth capped at 100 · No batch/exports</li>
                    </ul>

                    <PlanMoreDetails name="Free Explorer" price="$0" description="A simple place to start, with free searches each day." href={authenticated ? "/" : "/?signup=1"} action={authenticated ? "Open workspace" : "Create free account"}
                      rows={[
                        { label: "Result Depth Cap", value: "100 / query" },
                        { label: "Unlocked Scopes", value: `${FREE_TIER_OFFERS.length}/12 modules` },
                        { label: "Batch & Exports", value: "Upgrade required" },
                        { label: "Logged-in Devices", value: "2 devices" },
                        { label: "API Key Access", value: "Add balance ($5+)" },
                        { label: "Verification", value: "Email + Security Check" },
                      ]}
                    />
                  </div>
                  <Link href={authenticated ? "/" : "/?signup=1"} prefetch={false} className="paper-btn" style={{ textDecoration: "none", textAlign: "center", inlineSize: "100%" }}>
                    {authenticated ? "Current Base Scope" : "Create Free Account"}
                  </Link>
                </article>

                {PACKAGE_PLANS.map((pkg) => {
                  const searches = creditsToApproxSearches(pkg.includedCreditsUsd);
                  const isPopular = Boolean(pkg.popular);
                  return (
                    <article
                      key={pkg.id}
                      className={`pricing-plan-card ${isPopular ? "slate-scope" : "ivory-card"}`}
                      style={{
                        padding: "1.45rem",
                        display: "grid",
                        gap: "0.9rem",
                        alignContent: "space-between",
                        borderRadius: "1rem",
                        ...(isPopular
                          ? {
                              backgroundColor: "var(--slate)",
                              color: "var(--ivory)",
                              border: "2px solid var(--mist)",
                            }
                          : {}),
                      }}
                    >
                      <div style={{ display: "grid", gap: "0.65rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                          <strong style={{ fontSize: "1.15rem" }}>{pkg.name}</strong>
                          {isPopular && (
                            <span className="font-mono" style={{ fontSize: "0.68rem", fontWeight: 700, padding: "0.14rem 0.5rem", borderRadius: "999px", backgroundColor: "var(--mist)", color: "var(--slate)" }}>
                              POPULAR
                            </span>
                          )}
                        </div>
                        <div style={{ display: "flex", alignItems: "baseline", gap: "0.45rem" }}>
                          <span className="font-serif tabular-nums" style={{ fontSize: "2.25rem", fontWeight: 500, color: isPopular ? "var(--ivory)" : "var(--pine)" }}>
                            ${pkg.priceUsd}
                          </span>
                          <span className="font-mono" style={{ fontSize: "0.74rem", color: isPopular ? "var(--mist)" : "var(--slate-muted)" }}>
                            incl. ${pkg.includedCreditsUsd} credits
                          </span>
                        </div>
                        <p style={{ margin: 0, fontSize: "0.82rem", color: isPopular ? "rgba(255,252,245,0.8)" : "var(--slate-muted)" }}>
                          {pkg.tagline}
                        </p>
                        <ul style={{ margin: 0, paddingInlineStart: "1.1rem", fontSize: "0.82rem", display: "grid", gap: "0.32rem" }}>
                          <li><strong>~{searches.toLocaleString()}</strong> paid lookups (${pkg.includedCreditsUsd} balance)</li>
                          <li><strong>{pkg.dailyFreeLimit}</strong> free lookups / day · <strong>{pkg.maxSessions} devices</strong></li>
                          <li>
                            {pkg.offers.includes("batch")
                              ? `All 12 modules · Batch (25x) + Exports`
                              : `Core 10 modules · Depth ${pkg.maxQueryLimit.toLocaleString()}`}
                          </li>
                        </ul>

                        <PlanMoreDetails name={pkg.name} price={`$${pkg.priceUsd}`} description={pkg.tagline} href={`/checkout?kind=package&plan=${pkg.id}`} action={`Choose ${pkg.name}`}
                          rows={[
                            { label: "Result Depth Cap", value: `${pkg.maxQueryLimit.toLocaleString()} / query` },
                            { label: "Daily Free Quota", value: `${pkg.dailyFreeLimit} / day (resets UTC)` },
                            { label: "Wallet Credits", value: `$${pkg.includedCreditsUsd}.00 (~${searches.toLocaleString()} searches)` },
                            { label: "Batch Files & Exports", value: pkg.offers.includes("batch") ? "25x + CSV/MD/creds.txt" : "Single lookups + tools" },
                            { label: "Concurrent Devices", value: `${pkg.maxSessions} devices` },
                            { label: "Unlocked Scopes", value: `${pkg.offers.length}/12 modules` },
                            { label: "Developer API", value: "Metered ($1 mint fee)" },
                          ]}
                        />
                      </div>
                      <Link
                        href={`/checkout?kind=package&plan=${pkg.id}`}
                        className={isPopular ? "slate-btn" : "pine-submit-btn"}
                        style={{
                          textDecoration: "none",
                          textAlign: "center",
                          inlineSize: "100%",
                          ...(isPopular ? { backgroundColor: "var(--mist)", color: "var(--slate)", fontWeight: 700 } : {}),
                        }}
                      >
                        Buy {pkg.name} (${pkg.priceUsd}) →
                      </Link>
                    </article>
                  );
                })}
              </div>
            )}

            {/* 2. Unlimited Time Passes */}
            {sectionTab === "passes" && (
              <div id="passes" style={{ display: "grid", gap: "1rem" }}>
                <div className="ivory-card" style={{ padding: "1rem 1.2rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
                  <span style={{ fontSize: "0.86rem" }}>
                    <strong>Unlimited Time Passes</strong> unlock recurring daily allowances with higher device counts, deeper pulls, and free API bonuses on Yearly &amp; Lifetime tiers.
                  </span>
                  <span className="font-mono" style={{ fontSize: "0.75rem", color: "var(--pine)", fontWeight: 700 }}>
                    Instant activation via OxaPay
                  </span>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: "1rem", alignItems: "stretch" }}>
                  {TIME_PASS_PLANS.map((pass) => {
                    const highlight = Boolean(pass.flagship || pass.popular);
                    return (
                      <article
                        key={pass.id}
                        className={`pricing-plan-card ${pass.flagship ? "slate-scope" : "ivory-card"}`}
                        style={{
                          padding: "1.45rem",
                          display: "grid",
                          gap: "0.9rem",
                          alignContent: "space-between",
                          borderRadius: "1rem",
                          border: pass.popular ? "2px solid var(--pine)" : undefined,
                          ...(pass.flagship
                            ? { backgroundColor: "var(--slate)", color: "var(--ivory)", border: "2px solid var(--mist)" }
                            : {}),
                        }}
                      >
                        <div style={{ display: "grid", gap: "0.6rem" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                            <strong style={{ fontSize: "1.15rem" }}>{pass.name}</strong>
                            {(pass.flagship || pass.popular) && (
                              <span
                                className="font-mono"
                                style={{
                                  fontSize: "0.68rem",
                                  fontWeight: 700,
                                  padding: "0.14rem 0.5rem",
                                  borderRadius: "999px",
                                  backgroundColor: pass.flagship ? "var(--mist)" : "var(--pine)",
                                  color: pass.flagship ? "var(--slate)" : "var(--ivory)",
                                }}
                              >
                                {pass.flagship ? "BEST FOREVER" : "MOST CHOSEN"}
                              </span>
                            )}
                          </div>
                          <div style={{ display: "flex", alignItems: "baseline", gap: "0.45rem" }}>
                            <span className="font-serif tabular-nums" style={{ fontSize: "2.25rem", fontWeight: 500, color: highlight && pass.flagship ? "var(--ivory)" : "var(--pine)" }}>
                              ${pass.priceUsd}
                            </span>
                            <span className="font-mono" style={{ fontSize: "0.76rem", color: pass.flagship ? "var(--mist)" : "var(--slate-muted)" }}>
                              / {pass.durationLabel}
                            </span>
                          </div>
                          <ul style={{ margin: 0, paddingInlineStart: "1.1rem", fontSize: "0.82rem", display: "grid", gap: "0.32rem" }}>
                            {pass.perks.slice(0, 3).map((perk) => (
                              <li key={perk}>{perk}</li>
                            ))}
                          </ul>

                          <PlanMoreDetails name={pass.name} price={`$${pass.priceUsd}`} description={`${pass.durationLabel} access with a daily search allowance.`} href={`/checkout?kind=pass&plan=${pass.id}`} action={`Choose ${pass.name}`}
                            rows={[
                              { label: "Access Duration", value: pass.durationDays ? `${pass.durationDays} days` : "Permanent (No expiry)" },
                              { label: "Daily Fair-Use Cap", value: `${pass.dailyFairUseLimit.toLocaleString()} searches/day` },
                              { label: "Result Depth Cap", value: `${pass.maxQueryLimit.toLocaleString()} / query` },
                              { label: "Batch Target Cap", value: `${pass.maxBatchSize}x per request` },
                              { label: "Concurrent Devices", value: `${pass.maxSessions} devices` },
                              { label: "Wallet API Bonus", value: pass.bonusCreditsUsd > 0 ? `+$${pass.bonusCreditsUsd}.00 credits` : "Web lookups covered" },
                              { label: "Free API Key Slots", value: pass.freeApiKeySlots > 0 ? `${pass.freeApiKeySlots} slot(s) ($${pass.freeApiKeySlots} saved)` : "Standard ($1 creation)" },
                              { label: "Unlocked Modules", value: `${pass.offers.length}/12 scopes` },
                            ]}
                          />
                        </div>

                        <Link
                          href={`/checkout?kind=pass&plan=${pass.id}`}
                          className={pass.flagship ? "slate-btn" : "pine-submit-btn"}
                          style={{
                            textDecoration: "none",
                            textAlign: "center",
                            inlineSize: "100%",
                            ...(pass.flagship ? { backgroundColor: "var(--mist)", color: "var(--slate)", fontWeight: 700 } : {}),
                          }}
                        >
                          Unlock {pass.name} (${pass.priceUsd}) →
                        </Link>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. Bonus Top-Ups */}
        {sectionTab === "topup" && (
          <div id="topup" className="ivory-card" style={{ padding: "1.6rem", display: "grid", gap: "1.2rem", maxInlineSize: "840px", marginInline: "auto", inlineSize: "100%" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 500 }}>Bonus Credit Top-Up Calculator</h2>
                <span style={{ fontSize: "0.82rem", color: "var(--slate-muted)" }}>
                  Min deposit $5 · $5–$14.99 gets +$0.50 bonus · $15+ gets +10% bonus ($75 = $82.50)
                </span>
              </div>
              <span className="font-mono" style={{ fontSize: "0.76rem", color: "var(--pine)", fontWeight: 700 }}>
                $10 = 750 Searches
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: "0.6rem" }}>
              {[5, 10, 15, 30, 75, 100].map((amt) => {
                const b = computeTopupBonus(amt);
                return (
                  <button
                    key={amt}
                    type="button"
                    className={Number(topupInput) === amt ? "pine-submit-btn" : "paper-btn"}
                    style={{ display: "grid", gap: "0.15rem", textAlign: "left", padding: "0.7rem 0.85rem" }}
                    onClick={() => setTopupInput(String(amt))}
                  >
                    <strong className="font-mono" style={{ fontSize: "1.05rem" }}>${amt}</strong>
                    <span style={{ fontSize: "0.72rem", opacity: 0.88 }}>
                      Gets ${b.totalCreditedUsd.toFixed(2)} ({b.bonusLabel})
                    </span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "0.85rem", alignItems: "end" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, marginBlockEnd: "0.3rem" }}>
                  Custom Deposit Amount (USD, min $5)
                </label>
                <input
                  aria-label="Custom deposit amount in US dollars"
                  type="number"
                  min={5}
                  step="1"
                  className="ivory-input font-mono"
                  value={topupInput}
                  onChange={(e) => setTopupInput(e.target.value)}
                />
              </div>

              <div className="slate-scope" style={{ backgroundColor: "var(--slate)", color: "var(--ivory)", padding: "0.85rem 1rem", borderRadius: "0.65rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}>
                <div>
                  <div className="font-mono" style={{ fontSize: "0.7rem", color: "var(--mist)" }}>
                    CREDITED BALANCE ({topupCalc.bonusLabel})
                  </div>
                  <strong className="font-mono tabular-nums" style={{ fontSize: "1.35rem" }}>
                    ${topupCalc.totalCreditedUsd.toFixed(2)}
                  </strong>
                  <span className="font-mono" style={{ display: "block", fontSize: "0.72rem", color: "var(--mist)" }}>
                    ~{topupSearches.toLocaleString()} searches
                  </span>
                </div>
                <Link
                  href={`/checkout?kind=topup&amount=${Math.max(5, Math.round(parsedTopup * 100) / 100)}`}
                  className="slate-btn"
                  style={{ textDecoration: "none", backgroundColor: "var(--mist)", color: "var(--slate)", fontWeight: 700 }}
                >
                  Top Up →
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* 4. Developer & Reseller API Plans */}
        {sectionTab === "api" && (
          <div id="api" style={{ display: "grid", gap: "1.2rem" }}>
            <div className="ivory-card" style={{ padding: "1.35rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
              <div style={{ display: "grid", gap: "0.25rem", maxInlineSize: "660px" }}>
                <strong style={{ fontSize: "1.1rem" }}>Metered API Key — ${METERED_API_KEY_FEE_USD} Key Creation</strong>
                <span style={{ fontSize: "0.84rem", color: "var(--slate-muted)" }}>
                  Choose which services your key can use. Metered searches cost about $0.01333 each (750 for $10). At the standard 1× rate, enrichment is $0.005 per successful unique item (including cached results), and tools are $0.002 per request, including up to 20 synthetic addresses. Key-specific multipliers may apply. Yearly and Lifetime passes include free key slots.
                </span>
              </div>
              <Link href="/api-access" className="pine-submit-btn" style={{ textDecoration: "none" }}>
                Open API Key Studio →
              </Link>
            </div>

            <div className="ivory-card" style={{ padding: "1.1rem 1.35rem", display: "grid", gap: "0.4rem" }}>
              <strong style={{ fontSize: "0.95rem" }}>Unlimited API request limits</strong>
              <div className="font-mono" style={{ fontSize: "0.8rem", color: "var(--pine)", display: "flex", gap: "1rem", flexWrap: "wrap" }}>
                <span>Burst: {API_RATE_LIMIT_WINDOWS.perSecond} req/sec</span>
                <span>Sustained: {API_RATE_LIMIT_WINDOWS.perMinute} req/min</span>
                <span>Hourly: {API_RATE_LIMIT_WINDOWS.perHour} req/hr</span>
                <span>Daily: {API_RATE_LIMIT_WINDOWS.perDay.toLocaleString()} req/24h</span>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "1rem" }}>
              {API_UNLIMITED_PLANS.map((plan) => (
                <article
                  key={plan.id}
                  className={`pricing-plan-card ${plan.popular ? "slate-scope" : "ivory-card"}`}
                  style={{
                    padding: "1.35rem",
                    borderRadius: "0.95rem",
                    display: "grid",
                    gap: "0.8rem",
                    alignContent: "space-between",
                    ...(plan.popular ? { backgroundColor: "var(--slate)", color: "var(--ivory)", border: "2px solid var(--mist)" } : {}),
                  }}
                >
                  <div style={{ display: "grid", gap: "0.45rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <strong>{plan.durationLabel} Unlimited API</strong>
                      {plan.popular && (
                        <span className="font-mono" style={{ fontSize: "0.66rem", fontWeight: 700, padding: "0.12rem 0.45rem", borderRadius: "999px", backgroundColor: "var(--mist)", color: "var(--slate)" }}>
                          BEST SELLER
                        </span>
                      )}
                    </div>
                    <div className="font-serif tabular-nums" style={{ fontSize: "2.1rem", color: plan.popular ? "var(--ivory)" : "var(--pine)" }}>
                      ${plan.priceUsd}
                    </div>
                    <div style={{ fontSize: "0.8rem", opacity: 0.85 }}>
                      Zero per-query deductions for {plan.durationDays} days. Choose your API services at checkout.
                    </div>
                    <PlanMoreDetails name={`${plan.durationLabel} Unlimited API`} price={`$${plan.priceUsd}`} description={`API access for ${plan.durationDays} days, with no per-query deductions.`} href={`/checkout?kind=api_unlimited&plan=${plan.id}`} action={`Choose ${plan.durationLabel}`}
                      rows={[
                        { label: "Active Validity", value: `${plan.durationDays} days` },
                        { label: "Per-Second Burst", value: `${API_RATE_LIMIT_WINDOWS.perSecond} req / sec` },
                        { label: "Per-Minute Limit", value: `${API_RATE_LIMIT_WINDOWS.perMinute} req / min` },
                        { label: "Per-Hour Limit", value: `${API_RATE_LIMIT_WINDOWS.perHour} req / hr` },
                        { label: "Daily (24h) Ceiling", value: `${API_RATE_LIMIT_WINDOWS.perDay.toLocaleString()} req / 24h` },
                        { label: "Batch Target Cap", value: "25 targets / API call" },
                        { label: "Allowed Scopes", value: "Custom at checkout (up to 12/12)" },
                        { label: "Effective Cost", value: `$${(plan.priceUsd / (plan.durationDays / 30)).toFixed(2)}/mo eq.` },
                      ]}
                    />
                  </div>
                  <Link
                    href={`/checkout?kind=api_unlimited&plan=${plan.id}`}
                    className={plan.popular ? "slate-btn" : "pine-submit-btn"}
                    style={{
                      textDecoration: "none",
                      textAlign: "center",
                      inlineSize: "100%",
                      ...(plan.popular ? { backgroundColor: "var(--mist)", color: "var(--slate)", fontWeight: 700 } : {}),
                    }}
                  >
                    Buy {plan.durationLabel} (${plan.priceUsd}) →
                  </Link>
                </article>
              ))}
            </div>
          </div>
        )}

        {/* 5. Custom Checkboxes Builder */}
        {sectionTab === "custom" && (
          <div className="ivory-card" style={{ padding: "1.45rem", display: "grid", gap: "1rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 500 }}>Pick Individual Modules</h2>
                <span style={{ fontSize: "0.8rem", color: "var(--slate-muted)" }}>
                  Unlock only specific search or tool capabilities on your Client ID.
                </span>
              </div>
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <button type="button" className="paper-btn" style={{ fontSize: "0.74rem" }} onClick={() => setCustomOffers([...ALL_OFFER_IDS])}>
                  Select All
                </button>
                <button type="button" className="paper-btn" style={{ fontSize: "0.74rem" }} onClick={() => setCustomOffers([])}>
                  Clear
                </button>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 210px), 1fr))", gap: "0.55rem" }}>
              {OFFER_CATALOG.map((offer) => {
                const owned = authenticated && ownedSet.has(offer.id);
                const checked = owned || customOffers.includes(offer.id);
                return (
                  <label
                    key={offer.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.5rem",
                      padding: "0.62rem 0.78rem",
                      borderRadius: "0.6rem",
                      border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)",
                      backgroundColor: owned ? "rgba(46, 68, 61, 0.14)" : checked ? "rgba(46, 68, 61, 0.08)" : "var(--paper)",
                      cursor: owned ? "default" : "pointer",
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={owned}
                        onChange={() =>
                          setCustomOffers((prev) =>
                            prev.includes(offer.id) ? prev.filter((x) => x !== offer.id) : [...prev, offer.id]
                          )
                        }
                        style={{ accentColor: "var(--pine)", inlineSize: "16px", blockSize: "16px" }}
                      />
                      <span>
                        <strong style={{ display: "block", fontSize: "0.82rem" }}>{offer.label}</strong>
                        <span style={{ fontSize: "0.7rem", color: "var(--slate-muted)" }}>{offer.shortDesc}</span>
                      </span>
                    </span>
                    <span className="font-mono" style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--pine)" }}>
                      {owned ? "Owned" : `$${offer.priceUsd}`}
                    </span>
                  </label>
                );
              })}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", paddingBlockStart: "0.5rem", borderBlockStart: "1px solid var(--border-paper)" }}>
              <strong className="font-serif tabular-nums" style={{ fontSize: "1.45rem", color: "var(--pine)" }}>
                Total: ${customTotal.toFixed(2)} USD
              </strong>
              <Link
                href={`/checkout?kind=custom_offers&offers=${encodeURIComponent(customOffers.join(","))}`}
                className="pine-submit-btn"
                style={{ textDecoration: "none" }}
              >
                Continue to Checkout →
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
