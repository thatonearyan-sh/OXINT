"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import type { PassKind } from "@/lib/access-control";
import type { SessionRole } from "@/lib/auth";
import { captureAndGetReferralCode } from "@/lib/client-ref";
import { API_UNLIMITED_PLANS, PACKAGE_PLANS, TIME_PASS_PLANS, type OfferId } from "@/lib/offers";
import { HumanCheck, type HumanProof } from "./HumanCheck";
import { BrandMark, CloseIcon, CopyIcon, EyeMaskIcon } from "./Icons";
import { LandingShowcase } from "./LandingShowcase";

export interface AuthSuccessPayload {
  role: SessionRole;
  clientId?: string;
  fullName?: string;
  email?: string;
  planTier?: string;
  passType?: PassKind;
  passActive?: boolean;
  passExpiresAt?: string | null;
  maxQueryLimit?: number;
  maxBatchSize?: number;
  freeApiKeySlots?: number;
  allowedOffers: OfferId[];
  creditsUsd: number | null;
  dailyFreeRemaining: number | null;
  dailyFreeEffectiveLimit: number | null;
  label?: string;
  autoRoute?: "lookup" | "vault";
  evictedOldest?: boolean;
}

interface PasscodeGateProps {
  kickedNotice?: boolean;
  oxapayReady?: boolean;
  freeDailyLimit?: number;
  turnstileSiteKey?: string;
  onBeforeAuth?: () => Promise<void>;
  onSuccess: (payload: AuthSuccessPayload) => void;
}

export function PasscodeGate({
  kickedNotice = false,
  freeDailyLimit = 5,
  turnstileSiteKey = "",
  onBeforeAuth,
  onSuccess,
}: PasscodeGateProps) {
  const [entryMode, setEntryMode] = useState<"existing" | "new">("existing");
  const [newPlanMode, setNewPlanMode] = useState<"free" | "paid">("free");

  // Existing user state
  const [passcode, setPasscode] = useState("");
  const [clientIdInput, setClientIdInput] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);
  const [error, setError] = useState<string | null>(
    kickedNotice ? "Signed out: another login replaced the oldest active session." : null
  );
  const [conflictInfo, setConflictInfo] = useState<{
    activeCount: number;
    maxSessions: number;
    oldestJoinedAt?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [shakeTick, setShakeTick] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // New free user onboarding state
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [humanProof, setHumanProof] = useState<HumanProof | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [regError, setRegError] = useState<string | null>(null);
  const [regLoading, setRegLoading] = useState(false);
  const [createdReceipt, setCreatedReceipt] = useState<{
    passcode: string;
    clientId: string;
    payload: AuthSuccessPayload;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Forgot Passcode / Email Recovery state
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverEmail, setRecoverEmail] = useState("");
  const [recoverClientId, setRecoverClientId] = useState("");
  const [recoverProof, setRecoverProof] = useState<HumanProof | null>(null);
  const [recoverReset, setRecoverReset] = useState(0);
  const [recoverLoading, setRecoverLoading] = useState(false);
  const [recoverResult, setRecoverResult] = useState<string | null>(null);
  const [recoverError, setRecoverError] = useState<string | null>(null);

  useEffect(() => {
    captureAndGetReferralCode();
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("signup") === "1") {
        setEntryMode("new");
        setNewPlanMode("free");
      }
      if (params.has("orderId") && params.has("claimToken")) {
        window.location.replace(`/checkout${window.location.search}`);
      }
    } catch {
      // Ignore
    }
  }, []);

  function failWith(msg: string) {
    setError(msg);
    setShakeTick((n) => n + 1);
    requestAnimationFrame(() => {
      inputRef.current?.select();
      inputRef.current?.focus();
    });
  }

  async function submitPasscode(candidate: string, forceEvict = false) {
    const clean = candidate.trim();
    if (!clean) {
      failWith("Enter passcode.");
      return;
    }
    setLoading(true);
    setError(null);
    if (!forceEvict) setConflictInfo(null);

    try {
      if (onBeforeAuth) {
        await onBeforeAuth().catch(() => undefined);
      }
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          passcode: clean,
          ...(clientIdInput.trim() ? { clientId: clientIdInput.trim() } : {}),
          forceEvict,
        }),
      });
      const raw = await res.text();
      let data: {
        ok?: boolean;
        error?: string;
        conflict?: boolean;
        activeCount?: number;
        maxSessions?: number;
        oldestJoinedAt?: string;
        role?: SessionRole;
        clientId?: string;
        fullName?: string;
        email?: string;
        planTier?: string;
        passType?: PassKind;
        passActive?: boolean;
        passExpiresAt?: string | null;
        maxQueryLimit?: number;
        maxBatchSize?: number;
        freeApiKeySlots?: number;
        allowedOffers?: OfferId[];
        creditsUsd?: number | null;
        dailyFreeRemaining?: number | null;
        dailyFreeEffectiveLimit?: number | null;
        label?: string;
        autoRoute?: "lookup" | "vault";
        evictedOldest?: boolean;
      } = {};
      try {
        data = JSON.parse(raw);
      } catch {
        data = {};
      }

      if (res.status === 409 && data.conflict) {
        setConflictInfo({
          activeCount: data.activeCount ?? 2,
          maxSessions: data.maxSessions ?? 2,
          oldestJoinedAt: data.oldestJoinedAt,
        });
        setError(data.error || "2 users are already logged in on this password.");
        return;
      }

      if (!res.ok || !data.ok) {
        failWith(data.error || "Invalid passcode.");
        return;
      }

      onSuccess({
        role: data.role || "std",
        clientId: data.clientId,
        fullName: data.fullName,
        email: data.email,
        planTier: data.planTier,
        passType: data.passType,
        passActive: data.passActive,
        passExpiresAt: data.passExpiresAt,
        maxQueryLimit: data.maxQueryLimit,
        maxBatchSize: data.maxBatchSize,
        freeApiKeySlots: data.freeApiKeySlots,
        allowedOffers: data.allowedOffers || [],
        creditsUsd: data.creditsUsd ?? null,
        dailyFreeRemaining: data.dailyFreeRemaining ?? null,
        dailyFreeEffectiveLimit: data.dailyFreeEffectiveLimit ?? null,
        label: data.label,
        autoRoute: data.autoRoute,
        evictedOldest: data.evictedOldest,
      });
    } catch {
      failWith("Network error while verifying passcode.");
    } finally {
      setLoading(false);
    }
  }

  async function handleFreeRegister(e: React.FormEvent) {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      setRegError("Full Name is required.");
      return;
    }
    if (!email.includes("@")) {
      setRegError("Valid Email is required.");
      return;
    }
    if (!humanProof) {
      setRegError("Complete the robot verification check.");
      return;
    }

    setRegLoading(true);
    setRegError(null);
    try {
      if (onBeforeAuth) {
        await onBeforeAuth().catch(() => undefined);
      }
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          referralCode: captureAndGetReferralCode(),
          ...humanProof,
        }),
      });
      const raw = await res.text();
      let data: {
        ok?: boolean;
        error?: string;
        clientId?: string;
        fullName?: string;
        email?: string;
        passcode?: string;
        allowedOffers?: OfferId[];
        creditsUsd?: number | null;
        dailyFreeRemaining?: number | null;
        dailyFreeEffectiveLimit?: number | null;
      } = {};
      try {
        data = JSON.parse(raw);
      } catch {
        data = {};
      }

      if (!res.ok || !data.ok || !data.passcode || !data.clientId) {
        setRegError(data.error || "Could not create free account.");
        setCaptchaReset((n) => n + 1);
        return;
      }

      setCreatedReceipt({
        clientId: data.clientId,
        passcode: data.passcode,
        payload: {
          role: "key",
          clientId: data.clientId,
          fullName: data.fullName,
          email: data.email,
          planTier: "free",
          passType: "none",
          passActive: false,
          maxQueryLimit: 100,
          maxBatchSize: 1,
          freeApiKeySlots: 0,
          allowedOffers: data.allowedOffers || [],
          creditsUsd: data.creditsUsd ?? 0,
          dailyFreeRemaining: data.dailyFreeRemaining ?? freeDailyLimit,
          dailyFreeEffectiveLimit: data.dailyFreeEffectiveLimit ?? freeDailyLimit,
          label: data.fullName,
          autoRoute: "lookup",
        },
      });
    } catch {
      setRegError("Network error creating account.");
    } finally {
      setRegLoading(false);
    }
  }

  const cardWidth = entryMode === "new" && newPlanMode === "paid" ? "640px" : "495px";

  function jumpToSignup() {
    setEntryMode("new");
    setNewPlanMode("free");
    setCreatedReceipt(null);
    document.getElementById("gate-access-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function jumpToSignIn() {
    setEntryMode("existing");
    setCreatedReceipt(null);
    document.getElementById("gate-access-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => inputRef.current?.focus(), 200);
  }

  return (
    <div style={{ display: "grid" }}>
      <section className="landing-hero-band slate-scope">
        <div className="landing-hero-grid">
          <div style={{ display: "grid", gap: "1.1rem" }}>
            <span
              className="font-mono"
              style={{
                justifySelf: "start",
                fontSize: "0.72rem",
                fontWeight: 700,
                padding: "0.24rem 0.65rem",
                borderRadius: "999px",
                backgroundColor: "rgba(169, 201, 213, 0.14)",
                border: "1px solid rgba(169, 201, 213, 0.3)",
                color: "var(--mist)",
                letterSpacing: "0.04em",
              }}
            >
              BREACH CORRELATION · INDIAN &amp; NETWORK TOOLS · REST API V1
            </span>

            <h1
              style={{
                margin: 0,
                fontSize: "clamp(1.95rem, 4.4vw, 3.1rem)",
                fontWeight: 500,
                lineHeight: 1.09,
                letterSpacing: "-0.02em",
                color: "var(--ivory)",
              }}
            >
              Search leaked indexes, decode records &amp; automate lookups — from one console.
            </h1>

            <p
              style={{
                margin: 0,
                fontSize: "clamp(0.92rem, 1.5vw, 1.04rem)",
                color: "rgba(255, 252, 245, 0.8)",
                lineHeight: 1.6,
                maxInlineSize: "56ch",
              }}
            >
              Start free with <strong>{freeDailyLimit} searches/day</strong>, scale to metered retail credits ($10 = ~750 searches) or predictable Daily Fair-Use Passes ($14 Weekly – $69 Lifetime), and integrate <strong>oxint.vercel.app/api/v1</strong> with scoped keys.
            </p>

            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="pine-submit-btn" onClick={jumpToSignup}>
                Claim Free Account ({freeDailyLimit}/day)
              </button>
              <a
                href="#landing-demo"
                className="slate-btn"
                style={{ textDecoration: "none", borderColor: "var(--mist)", color: "var(--mist)" }}
              >
                Interactive Live Preview ↓
              </a>
              <Link href="/pricing" className="slate-btn" style={{ textDecoration: "none" }}>
                Plans &amp; API Pricing
              </Link>
            </div>

            <div className="landing-proof-strip">
              {[
                { val: `${freeDailyLimit} / day`, label: "Free Explorer tier" },
                { val: "6 Tools", label: "PAN · IFSC · PIN · IP · DNS" },
                { val: "3 / sec", label: "REST API v1 burst limit" },
                { val: "Instant", label: "OxaPay Crypto + INR Vouchers" },
              ].map((s) => (
                <div key={s.label} className="landing-proof-tile">
                  <strong className="font-mono" style={{ fontSize: "0.94rem", color: "var(--mist)" }}>
                    {s.val}
                  </strong>
                  <span style={{ fontSize: "0.72rem", color: "rgba(255, 252, 245, 0.72)" }}>{s.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div
            id="gate-access-card"
            style={{
              inlineSize: "100%",
              maxInlineSize: cardWidth,
              justifySelf: "center",
            }}
          >
            <div
              key={shakeTick > 0 ? `shake-${shakeTick}` : "gate-card"}
              className={`paper-scope ivory-card${shakeTick > 0 ? " shake-once" : ""}`}
              style={{
                inlineSize: "100%",
                padding: "clamp(1.25rem, 3.5vw, 1.8rem)",
                color: "var(--slate)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.65rem", marginBlockEnd: "1rem", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                  <BrandMark tone="paper" size={28} />
                  <h2 style={{ margin: 0, fontSize: "1.3rem", fontWeight: 500 }}>{BRAND.name} Access</h2>
                </div>

            <div
              role="tablist"
              aria-label="Account mode"
              style={{
                display: "inline-flex",
                padding: "0.2rem",
                borderRadius: "0.55rem",
                backgroundColor: "var(--paper)",
                border: "1px solid var(--border-paper)",
                gap: "0.2rem",
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={entryMode === "existing"}
                onClick={() => {
                  setEntryMode("existing");
                  setCreatedReceipt(null);
                }}
                style={{
                  padding: "0.35rem 0.72rem",
                  borderRadius: "0.42rem",
                  border: 0,
                  cursor: "pointer",
                  fontSize: "0.78rem",
                  fontWeight: 700,
                  backgroundColor: entryMode === "existing" ? "var(--pine)" : "transparent",
                  color: entryMode === "existing" ? "var(--ivory)" : "var(--slate)",
                }}
              >
                Existing User
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={entryMode === "new"}
                onClick={() => setEntryMode("new")}
                style={{
                  padding: "0.35rem 0.72rem",
                  borderRadius: "0.42rem",
                  border: 0,
                  cursor: "pointer",
                  fontSize: "0.78rem",
                  fontWeight: 700,
                  backgroundColor: entryMode === "new" ? "var(--pine)" : "transparent",
                  color: entryMode === "new" ? "var(--ivory)" : "var(--slate)",
                }}
              >
                New User
              </button>
            </div>
          </div>

          {entryMode === "existing" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitPasscode(passcode, false);
              }}
              style={{ display: "grid", gap: "0.95rem" }}
            >
              <div>
                <label
                  htmlFor="workspace-passcode"
                  style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBlockEnd: "0.35rem" }}
                >
                  Passcode
                </label>
                <div className="input-slot">
                  <input
                    ref={inputRef}
                    id="workspace-passcode"
                    type={showPasscode ? "text" : "password"}
                    autoComplete="current-password"
                    className={`ivory-input ${passcode ? "has-2-icons" : "has-clear"}`}
                    placeholder="Enter passcode"
                    value={passcode}
                    onChange={(e) => {
                      setPasscode(e.target.value);
                      if (conflictInfo) setConflictInfo(null);
                    }}
                  />
                  <span className="input-actions">
                    {passcode && (
                      <button
                        type="button"
                        className="input-icon-btn"
                        aria-label="Clear passcode"
                        onClick={() => {
                          setPasscode("");
                          setConflictInfo(null);
                          inputRef.current?.focus();
                        }}
                      >
                        <CloseIcon width={15} height={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="input-icon-btn"
                      aria-label={showPasscode ? "Hide passcode" : "Show passcode"}
                      aria-pressed={showPasscode}
                      title={showPasscode ? "Hide passcode" : "Show passcode"}
                      onClick={() => {
                        setShowPasscode((p) => !p);
                        inputRef.current?.focus();
                      }}
                    >
                      <EyeMaskIcon masked={showPasscode} width={16} height={16} />
                    </button>
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="workspace-client-id"
                  style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "var(--slate-muted)", marginBlockEnd: "0.3rem" }}
                >
                  Client ID (optional)
                </label>
                <input
                  id="workspace-client-id"
                  type="text"
                  className="ivory-input font-mono"
                  placeholder="CL-XXXXXX (leave blank if none)"
                  value={clientIdInput}
                  onChange={(e) => setClientIdInput(e.target.value)}
                />
              </div>

              {conflictInfo ? (
                <div
                  role="alert"
                  style={{
                    padding: "0.85rem 0.95rem",
                    borderRadius: "0.6rem",
                    backgroundColor: "rgba(35, 52, 64, 0.08)",
                    border: "1px solid var(--slate)",
                    display: "grid",
                    gap: "0.6rem",
                  }}
                >
                  <div style={{ fontSize: "0.86rem", fontWeight: 700 }}>
                    {conflictInfo.activeCount} of {conflictInfo.maxSessions} devices are already signed in on this password.
                  </div>
                  {conflictInfo.oldestJoinedAt && (
                    <div style={{ fontSize: "0.75rem", color: "var(--slate-muted)" }}>
                      Oldest session started: {new Date(conflictInfo.oldestJoinedAt).toLocaleString()}
                    </div>
                  )}
                  <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="pine-submit-btn"
                      disabled={loading}
                      onClick={() => void submitPasscode(passcode, true)}
                      style={{ flex: 1 }}
                    >
                      {loading ? "Signing In..." : "Sign Out Oldest & Continue"}
                    </button>
                    <button
                      type="button"
                      className="paper-btn"
                      onClick={() => {
                        setConflictInfo(null);
                        setError(null);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {error && (
                    <p
                      role="alert"
                      style={{
                        margin: 0,
                        padding: "0.55rem 0.75rem",
                        borderRadius: "0.5rem",
                        backgroundColor: "rgba(35, 52, 64, 0.08)",
                        border: "1px solid rgba(35, 52, 64, 0.25)",
                        fontSize: "0.85rem",
                        fontWeight: 600,
                      }}
                    >
                      {error}
                    </p>
                  )}

                  <button type="submit" className="pine-submit-btn" disabled={loading} style={{ inlineSize: "100%" }}>
                    {loading ? "Checking..." : "Unlock"}
                  </button>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.4rem", paddingTop: "0.2rem" }}>
                    <button
                      type="button"
                      onClick={() => {
                        setRecoverOpen((p) => !p);
                        setRecoverError(null);
                        setRecoverResult(null);
                      }}
                      style={{
                        background: "none",
                        border: 0,
                        padding: 0,
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: "var(--pine)",
                        cursor: "pointer",
                        textDecoration: "underline",
                      }}
                    >
                      {recoverOpen ? "Back to Unlock" : "Forgot Passcode? Recover via Email"}
                    </button>
                    <Link href="/faq" style={{ fontSize: "0.76rem", color: "var(--slate-muted)" }}>
                      Need help?
                    </Link>
                  </div>

                  {recoverOpen && (
                    <div
                      style={{
                        marginTop: "0.35rem",
                        padding: "0.9rem",
                        borderRadius: "0.65rem",
                        backgroundColor: "var(--paper)",
                        border: "1px solid var(--border-paper)",
                        display: "grid",
                        gap: "0.65rem",
                      }}
                    >
                      <strong style={{ fontSize: "0.86rem" }}>Email Passcode Recovery</strong>
                      <input
                        type="email"
                        className="ivory-input"
                        placeholder="Account email *"
                        value={recoverEmail}
                        onChange={(e) => setRecoverEmail(e.target.value)}
                      />
                      <input
                        type="text"
                        className="ivory-input font-mono"
                        placeholder="Client ID (optional, CL-XXXXXX)"
                        value={recoverClientId}
                        onChange={(e) => setRecoverClientId(e.target.value)}
                      />
                      <HumanCheck
                        siteKey={turnstileSiteKey}
                        action="recover"
                        resetSignal={recoverReset}
                        onProofChange={setRecoverProof}
                      />
                      {recoverError && (
                        <p style={{ margin: 0, fontSize: "0.8rem", fontWeight: 600 }}>{recoverError}</p>
                      )}
                      {recoverResult && (
                        <p style={{ margin: 0, fontSize: "0.8rem", fontWeight: 600, color: "var(--pine)" }}>{recoverResult}</p>
                      )}
                      <button
                        type="button"
                        className="paper-btn"
                        disabled={recoverLoading}
                        onClick={async () => {
                          if (!recoverEmail.includes("@")) {
                            setRecoverError("Enter a valid email address.");
                            return;
                          }
                          if (!recoverProof) {
                            setRecoverError("Complete human check first.");
                            return;
                          }
                          setRecoverLoading(true);
                          setRecoverError(null);
                          setRecoverResult(null);
                          try {
                            const r = await fetch("/api/recover", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                email: recoverEmail.trim(),
                                clientId: recoverClientId.trim() || undefined,
                                ...recoverProof,
                              }),
                            });
                            const d = (await r.json()) as { ok?: boolean; error?: string; message?: string };
                            if (!r.ok || !d.ok) {
                              setRecoverError(d.error || "Recovery unavailable.");
                              setRecoverReset((n) => n + 1);
                            } else {
                              setRecoverResult(d.message || "Fresh credentials sent if account exists.");
                            }
                          } catch {
                            setRecoverError("Network error requesting recovery.");
                          } finally {
                            setRecoverLoading(false);
                          }
                        }}
                      >
                        {recoverLoading ? "Sending..." : "Email Fresh Passcode"}
                      </button>
                    </div>
                  )}
                </>
              )}
            </form>
          ) : createdReceipt ? (
            <div style={{ display: "grid", gap: "1rem" }}>
              <div
                className="slate-scope"
                style={{
                  backgroundColor: "var(--slate)",
                  color: "var(--ivory)",
                  padding: "1.1rem 1.2rem",
                  borderRadius: "0.75rem",
                  border: "1px solid var(--mist)",
                  display: "grid",
                  gap: "0.55rem",
                }}
              >
                <div className="font-mono" style={{ fontSize: "0.72rem", color: "var(--mist)" }}>
                  ACCOUNT CREATED · {createdReceipt.clientId}
                </div>
                <div style={{ fontSize: "0.82rem", color: "rgba(255,252,245,0.85)" }}>
                  Save your Passcode and Client ID to log back in anytime:
                </div>
                <div className="font-mono" style={{ fontSize: "1.2rem", fontWeight: 700, letterSpacing: "0.05em" }}>
                  {createdReceipt.passcode}
                </div>
                <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="slate-btn"
                    onClick={() => {
                      navigator.clipboard?.writeText(
                        `Client ID: ${createdReceipt.clientId}\nPasscode: ${createdReceipt.passcode}`
                      );
                      setCopiedKey(true);
                      setTimeout(() => setCopiedKey(false), 1400);
                    }}
                  >
                    <CopyIcon width={13} height={13} />
                    <span>{copiedKey ? "Copied ✓" : "Copy Details"}</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                className="pine-submit-btn"
                style={{ inlineSize: "100%" }}
                onClick={() => onSuccess(createdReceipt.payload)}
              >
                Continue to Workspace ({freeDailyLimit}/day Free)
              </button>
            </div>
          ) : (
            <div style={{ display: "grid", gap: "0.95rem" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.45rem" }}>
                <button
                  type="button"
                  className={newPlanMode === "free" ? "pine-submit-btn" : "paper-btn"}
                  style={{ fontSize: "0.8rem", padding: "0.5rem 0.65rem" }}
                  onClick={() => setNewPlanMode("free")}
                >
                  Free ({freeDailyLimit}/day)
                </button>
                <button
                  type="button"
                  className={newPlanMode === "paid" ? "pine-submit-btn" : "paper-btn"}
                  style={{ fontSize: "0.8rem", padding: "0.5rem 0.65rem" }}
                  onClick={() => setNewPlanMode("paid")}
                >
                  Paid Plans &amp; Passes
                </button>
              </div>

              {newPlanMode === "free" ? (
                <form onSubmit={handleFreeRegister} style={{ display: "grid", gap: "0.85rem" }}>
                  <div style={{ fontSize: "0.78rem", color: "var(--slate-muted)" }}>
                    Includes <strong style={{ color: "var(--pine)" }}>{freeDailyLimit} free searches/day</strong> across single lookups &amp; tools. Batch &amp; bulk exports unlock on paid tiers.
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, marginBlockEnd: "0.3rem" }}>
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      className="ivory-input"
                      placeholder="Enter your full name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, marginBlockEnd: "0.3rem" }}>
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

                  <HumanCheck
                    siteKey={turnstileSiteKey}
                    action="register"
                    resetSignal={captchaReset}
                    onProofChange={setHumanProof}
                  />

                  {regError && (
                    <p
                      role="alert"
                      style={{
                        margin: 0,
                        padding: "0.55rem 0.75rem",
                        borderRadius: "0.5rem",
                        backgroundColor: "rgba(35, 52, 64, 0.08)",
                        border: "1px solid rgba(35, 52, 64, 0.25)",
                        fontSize: "0.82rem",
                        fontWeight: 600,
                      }}
                    >
                      {regError}
                    </p>
                  )}

                  <button type="submit" className="pine-submit-btn" disabled={regLoading} style={{ inlineSize: "100%" }}>
                    {regLoading ? "Creating Account..." : "Create Free Account"}
                  </button>
                </form>
              ) : (
                <div style={{ display: "grid", gap: "0.9rem" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 195px), 1fr))", gap: "0.65rem" }}>
                    {PACKAGE_PLANS.map((p) => (
                      <Link
                        key={p.id}
                        href={`/checkout?kind=package&plan=${p.id}`}
                        style={{
                          padding: "0.85rem",
                          borderRadius: "0.65rem",
                          border: p.popular ? "1.5px solid var(--pine)" : "1px solid var(--border-paper)",
                          backgroundColor: "var(--paper)",
                          textDecoration: "none",
                          color: "inherit",
                          display: "grid",
                          gap: "0.25rem",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <strong style={{ fontSize: "0.88rem" }}>{p.name}</strong>
                          <strong className="font-mono" style={{ color: "var(--pine)" }}>${p.priceUsd}</strong>
                        </div>
                        <span style={{ fontSize: "0.73rem", color: "var(--slate-muted)" }}>
                          ${p.includedCreditsUsd} credits + {p.dailyFreeLimit}/day · {p.maxSessions} devices
                        </span>
                      </Link>
                    ))}
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))", gap: "0.55rem" }}>
                    {TIME_PASS_PLANS.map((p) => (
                      <Link
                        key={p.id}
                        href={`/checkout?kind=pass&plan=${p.id}`}
                        style={{
                          padding: "0.72rem",
                          borderRadius: "0.6rem",
                          border: "1px solid var(--border-paper)",
                          backgroundColor: "var(--paper)",
                          textDecoration: "none",
                          color: "inherit",
                          display: "grid",
                          gap: "0.2rem",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <strong style={{ fontSize: "0.82rem" }}>{p.name}</strong>
                          <strong className="font-mono" style={{ color: "var(--pine)" }}>${p.priceUsd}</strong>
                        </div>
                        <span style={{ fontSize: "0.7rem", color: "var(--slate-muted)" }}>
                          {p.durationLabel} · {p.maxSessions} devices
                        </span>
                      </Link>
                    ))}
                  </div>

                  <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", paddingBlockStart: "0.4rem", borderBlockStart: "1px solid var(--border-paper)" }}>
                    <span className="font-mono" style={{ fontSize: "0.74rem", color: "var(--slate-muted)" }}>
                      Unlimited API Keys from ${API_UNLIMITED_PLANS[0].priceUsd}/mo
                    </span>
                    <div style={{ display: "flex", gap: "0.5rem" }}>
                      <Link href="/pricing" className="paper-btn" style={{ textDecoration: "none", fontSize: "0.8rem" }}>
                        Compare All Plans
                      </Link>
                      <Link href="/checkout" className="pine-submit-btn" style={{ textDecoration: "none", fontSize: "0.8rem" }}>
                        Open Full Checkout →
                      </Link>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
            </div>
          </div>
        </div>
      </section>

      <LandingShowcase
        freeDailyLimit={freeDailyLimit}
        onStartFreeSignup={jumpToSignup}
        onFocusSignIn={jumpToSignIn}
      />
    </div>
  );
}
