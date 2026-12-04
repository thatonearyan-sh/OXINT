"use client";

import { userFacingError } from "@/lib/user-facing-error";

import { useState } from "react";
import { buildBuyerApiKitHtml } from "@/lib/api-docs-kit";
import { deploymentApi } from "@/lib/api-locations";
import type { ApiKeyPublicInfo, KeyStatusValue, KeyWalletMode } from "@/lib/api-keys";
import type { usageView } from "@/lib/api-usage";
import { ALL_OFFER_IDS, OFFER_CATALOG, type OfferId } from "@/lib/offers";
import type { UpstreamChannelPolicy, UpstreamChannelSnapshot } from "@/lib/upstream-health";

interface ClientRef {
  id: string;
  clientId: string;
  fullName: string;
}

interface BatchMintedItem {
  apiKey: ApiKeyPublicInfo;
  secret: string;
}

interface Props {
  clients: ClientRef[];
  apiKeys: ApiKeyPublicInfo[];
  upstreamHealth: UpstreamChannelSnapshot[];
  onRefresh: () => Promise<void>;
  onNotify?: (msg: string) => void;
  onSecretRevealed: (banner: { title: string; clientId?: string; passcode: string }) => void;
}

const list = (s: string) => s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
const optNum = (s: string) => (s.trim() === "" ? null : Number(s));
const SEARCH_OFFERS: OfferId[] = ["email", "phone", "identity", "vehicle", "ip_leak", "composite", "batch"];
const INDIA_TOOL_OFFERS: OfferId[] = ["pan_decoder", "bank_post", "vehicle", "phone", "address_gen"];

function badgeStyle(status: string) {
  if (status === "active") return { bg: "rgba(46, 68, 61, 0.14)", color: "var(--pine)" };
  if (status === "paused" || status === "scheduled") return { bg: "#FDF3E7", color: "#8B4A1B" };
  return { bg: "#FDECEB", color: "#8C3027" };
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function makeHandoverText(k: ApiKeyPublicInfo) {
  const budgetLine =
    k.billingMode === "unlimited"
      ? "Plan: Unlimited Rate-Limited Access"
      : k.billingMode === "prepaid"
      ? `Prepaid Budget: $${Number(k.creditBalanceUsd ?? 0).toFixed(2)}`
      : "Billing: Linked Account Wallet";
  const expLine = k.expiresAt
    ? `Expires: ${new Date(k.expiresAt).toLocaleDateString()}`
    : k.slidingDurationDays
    ? `Duration: ${k.slidingDurationDays} days (starts on first request)`
    : "Expiry: No expiry";
  const caps = [
    k.monthlySpendLimitUsd != null ? `Monthly Cap $${k.monthlySpendLimitUsd}` : null,
    k.dailyRequestLimit != null ? `${k.dailyRequestLimit}/day` : null,
    k.maxTotalRequests != null ? `${k.maxTotalRequests} total calls` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return [
    `OXINT API Key Handover — ${k.name}`,
    `Secret Key: ${k.keyPreview} (paste the full secret shared separately)`,
    budgetLine,
    expLine,
    `Enabled Scopes: ${k.allowedOffers.join(", ")}`,
    `Rate Limits: ${k.effectiveRateLimits.perSecond}/s · ${k.effectiveRateLimits.perMinute}/m · ${k.effectiveRateLimits.perHour}/h · ${k.effectiveRateLimits.perDay}/day`,
    ...(caps ? [`Extra Quotas: ${caps}`] : []),
    `API Base URL: ${deploymentApi}`,
    `Self-Check Status & Docs: https://oxint.vercel.app/api-docs`,
  ].join("\n");
}

type KeyUsageData = Awaited<ReturnType<typeof usageView>>;

export function VaultApiKeysPanel({ clients, apiKeys, upstreamHealth, onRefresh, onNotify, onSecretRevealed }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [probing, setProbing] = useState<string | null>(null);

  // Builder state
  const [name, setName] = useState("Partner Automation Key");
  const [walletMode, setWalletMode] = useState<KeyWalletMode>("standalone");
  const [creditBalance, setCreditBalance] = useState("10");
  const [targetClientId, setTargetClientId] = useState("");
  const [expiryMode, setExpiryMode] = useState<"fixed" | "sliding" | "never">("fixed");
  const [days, setDays] = useState("30");
  const [startsAt, setStartsAt] = useState("");
  const [batchCount, setBatchCount] = useState(1);
  const [offers, setOffers] = useState<OfferId[]>([...ALL_OFFER_IDS]);

  // Advanced composable knobs
  const [monthlyCap, setMonthlyCap] = useState("");
  const [lifetimeCap, setLifetimeCap] = useState("");
  const [dailyCap, setDailyCap] = useState("");
  const [totalCap, setTotalCap] = useState("");
  const [maxQueryLimit, setMaxQueryLimit] = useState("10000");
  const [maxBatch, setMaxBatch] = useState("25");
  const [multiplier, setMultiplier] = useState("1");
  const [rateSec, setRateSec] = useState("");
  const [rateMin, setRateMin] = useState("");
  const [rateHour, setRateHour] = useState("");
  const [rateDay, setRateDay] = useState("");
  const [channel, setChannel] = useState<UpstreamChannelPolicy>("auto");
  const [allowBypass, setAllowBypass] = useState(true);
  const [sandboxMode, setSandboxMode] = useState(false);
  const [ips, setIps] = useState("");
  const [origins, setOrigins] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [initialStatus, setInitialStatus] = useState<KeyStatusValue>("active");
  const [statusNote, setStatusNote] = useState("");
  const [minting, setMinting] = useState(false);
  const [batchMinted, setBatchMinted] = useState<BatchMintedItem[] | null>(null);

  // Per-key inline edit & usage drawer
  const [editing, setEditing] = useState<string | null>(null);
  const [editPatch, setEditPatch] = useState<Record<string, string>>({});
  const [editOffers, setEditOffers] = useState<OfferId[]>([]);
  const [editAllowBypass, setEditAllowBypass] = useState(true);
  const [editSandbox, setEditSandbox] = useState(false);
  const [usageKeyId, setUsageKeyId] = useState<string | null>(null);
  const [usageData, setUsageData] = useState<KeyUsageData | null>(null);

  function applyPreset(preset: "prepaid10" | "unlimited30" | "trial7" | "india" | "vip") {
    setError(null);
    if (preset === "prepaid10") {
      setName("Prepaid $10 Key");
      setWalletMode("standalone");
      setCreditBalance("10");
      setExpiryMode("never");
      setDays("30");
      setOffers([...ALL_OFFER_IDS]);
      setDailyCap("");
      setTotalCap("");
      setMonthlyCap("");
      setMaxQueryLimit("10000");
      setMaxBatch("25");
      setMultiplier("1");
      setAllowBypass(false);
      setSandboxMode(false);
      setChannel("auto");
      setRateSec(""); setRateMin(""); setRateHour(""); setRateDay("");
    } else if (preset === "unlimited30") {
      setName("30-Day Unlimited Key");
      setWalletMode("unlimited");
      setCreditBalance("");
      setExpiryMode("fixed");
      setDays("30");
      setOffers([...ALL_OFFER_IDS]);
      setDailyCap("");
      setTotalCap("");
      setAllowBypass(true);
      setSandboxMode(false);
      setChannel("auto");
    } else if (preset === "trial7") {
      setName("7-Day Safe Trial");
      setWalletMode("standalone");
      setCreditBalance("1");
      setExpiryMode("sliding");
      setDays("7");
      setOffers(["email", "phone", "pan_decoder", "bank_post", "address_gen"]);
      setDailyCap("100");
      setTotalCap("250");
      setMaxQueryLimit("500");
      setMaxBatch("5");
      setAllowBypass(false);
      setChannel("auto");
    } else if (preset === "india") {
      setName("India Verification Pack");
      setWalletMode("standalone");
      setCreditBalance("5");
      setExpiryMode("never");
      setOffers([...INDIA_TOOL_OFFERS]);
      setDailyCap("");
      setAllowBypass(false);
      setChannel("auto");
    } else {
      setName("VIP Dedicated Unlimited");
      setWalletMode("unlimited");
      setExpiryMode("fixed");
      setDays("90");
      setOffers([...ALL_OFFER_IDS]);
      setRateSec("10"); setRateMin("300"); setRateHour("2500"); setRateDay("15000");
      setAllowBypass(true);
      setChannel("app");
    }
  }

  function buildRatePayload(s: string, m: string, h: string, d: string) {
    const out: Record<string, number> = {};
    if (s.trim()) out.perSecond = Number(s);
    if (m.trim()) out.perMinute = Number(m);
    if (h.trim()) out.perHour = Number(h);
    if (d.trim()) out.perDay = Number(d);
    return Object.keys(out).length ? out : null;
  }

  async function handleProbeChannel(ch: "app" | "personal") {
    setProbing(ch);
    setError(null);
    try {
      const res = await fetch("/api/vault", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "probeUpstream", channel: ch }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(userFacingError(data.error, "Probe failed.", res.status));
        return;
      }
      onNotify?.(
        `${ch.toUpperCase()} channel live check OK${data.probe?.balanceUsd != null ? ` · Balance: $${data.probe.balanceUsd}` : ""}`
      );
      await onRefresh();
    } catch {
      setError("Network error probing channel.");
    } finally {
      setProbing(null);
    }
  }

  async function handleMint(e: React.FormEvent) {
    e.preventDefault();
    if (!offers.length) {
      setError("Select at least one service scope.");
      return;
    }
    if (walletMode === "owner" && !targetClientId) {
      setError("Pick an owner client or switch Wallet Mode to Standalone Prepaid / Unlimited.");
      return;
    }
    setMinting(true);
    setError(null);
    setBatchMinted(null);
    try {
      const dayNum = Math.max(1, Math.min(3650, Number(days) || 30));
      const payload: Record<string, unknown> = {
        name: name.trim() || "OXINT API Key",
        keyType: walletMode === "unlimited" ? "unlimited" : "metered",
        walletMode,
        ...(walletMode === "owner" ? { targetOwnerKeyId: targetClientId } : {}),
        ...(walletMode === "standalone" ? { creditBalanceUsd: Number(creditBalance || 0) } : {}),
        ...(expiryMode === "fixed" ? { durationDays: dayNum } : {}),
        ...(expiryMode === "sliding" ? { slidingDurationDays: dayNum } : {}),
        ...(startsAt.trim() ? { startsAt: new Date(startsAt).toISOString() } : {}),
        allowedOffers: offers,
        monthlySpendLimitUsd: optNum(monthlyCap),
        lifetimeSpendLimitUsd: optNum(lifetimeCap),
        dailyRequestLimit: optNum(dailyCap),
        maxTotalRequests: optNum(totalCap),
        maxQueryLimit: optNum(maxQueryLimit),
        maxBatchSize: optNum(maxBatch),
        priceMultiplier: multiplier.trim() ? Number(multiplier) : 1,
        allowCacheBypass: allowBypass,
        sandboxMode,
        upstreamChannel: channel,
        customRateLimits: buildRatePayload(rateSec, rateMin, rateHour, rateDay),
        allowedIps: list(ips),
        allowedOrigins: list(origins),
        ...(webhookUrl.trim() ? { webhookUrl: webhookUrl.trim() } : {}),
        status: initialStatus,
        ...(statusNote.trim() ? { statusReason: statusNote.trim() } : {}),
        count: batchCount,
      };
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(userFacingError(data.error, `Mint failed (${res.status}).`, res.status));
        return;
      }
      if (Array.isArray(data.batch)) {
        setBatchMinted(data.batch);
        onNotify?.(`Minted ${data.batch.length} isolated API keys`);
      } else {
        onSecretRevealed({
          title: `New Developer API Key (${data.apiKey?.name || "API"})`,
          clientId: data.apiKey?.billingMode?.toUpperCase(),
          passcode: data.secret,
        });
        onNotify?.("Developer API key minted");
      }
      await onRefresh();
    } catch {
      setError("Network error minting API key.");
    } finally {
      setMinting(false);
    }
  }

  async function patchKey(apiKeyId: string, body: Record<string, unknown>, msg: string) {
    setBusyId(apiKeyId);
    setError(null);
    try {
      const res = await fetch("/api/keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKeyId, ...body }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(userFacingError(data.error, "Key update failed.", res.status));
        return;
      }
      if (data.rotatedSecret) {
        onSecretRevealed({
          title: `Rotated API Key (${data.apiKey?.name || "API"})`,
          passcode: data.rotatedSecret,
        });
      }
      onNotify?.(msg);
      await onRefresh();
    } catch {
      setError("Network error updating key.");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteKey(apiKeyId: string) {
    setBusyId(apiKeyId);
    setError(null);
    try {
      const res = await fetch("/api/keys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKeyId }),
      });
      if (!res.ok) {
        setError("Failed to delete API key.");
        return;
      }
      onNotify?.("API key deleted");
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  async function loadUsage(apiKeyId: string) {
    if (usageKeyId === apiKeyId) {
      setUsageKeyId(null);
      return;
    }
    setBusyId(apiKeyId);
    setError(null);
    try {
      const res = await fetch(`/api/keys/usage?apiKeyId=${encodeURIComponent(apiKeyId)}&limit=15`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(userFacingError(data.error, "Could not load usage.", res.status));
        return;
      }
      setUsageKeyId(apiKeyId);
      setUsageData(data);
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(k: ApiKeyPublicInfo) {
    if (editing === k.id) {
      setEditing(null);
      return;
    }
    setEditing(k.id);
    setEditOffers(k.allowedOffers);
    setEditAllowBypass(k.allowCacheBypass);
    setEditSandbox(k.sandboxMode);
    setEditPatch({
      name: k.name,
      walletMode: k.walletMode,
      creditBalanceUsd: k.creditBalanceUsd != null ? String(k.creditBalanceUsd) : "",
      status: k.status,
      statusReason: k.statusReason ?? "",
      monthlySpendLimitUsd: k.monthlySpendLimitUsd != null ? String(k.monthlySpendLimitUsd) : "",
      lifetimeSpendLimitUsd: k.lifetimeSpendLimitUsd != null ? String(k.lifetimeSpendLimitUsd) : "",
      dailyRequestLimit: k.dailyRequestLimit != null ? String(k.dailyRequestLimit) : "",
      maxTotalRequests: k.maxTotalRequests != null ? String(k.maxTotalRequests) : "",
      maxQueryLimit: k.maxQueryLimit != null ? String(k.maxQueryLimit) : "",
      maxBatchSize: k.maxBatchSize != null ? String(k.maxBatchSize) : "",
      priceMultiplier: String(k.priceMultiplier ?? 1),
      upstreamChannel: k.upstreamChannel ?? "auto",
      perSecond: k.customRateLimits?.perSecond != null ? String(k.customRateLimits.perSecond) : "",
      perMinute: k.customRateLimits?.perMinute != null ? String(k.customRateLimits.perMinute) : "",
      perHour: k.customRateLimits?.perHour != null ? String(k.customRateLimits.perHour) : "",
      perDay: k.customRateLimits?.perDay != null ? String(k.customRateLimits.perDay) : "",
      allowedIps: (k.allowedIps ?? []).join("\n"),
      allowedOrigins: (k.allowedOrigins ?? []).join("\n"),
      expiresAt: k.expiresAt ? k.expiresAt.slice(0, 16) : "",
      slidingDurationDays: k.slidingDurationDays != null ? String(k.slidingDurationDays) : "",
    });
  }

  return (
    <div className="ivory-card" style={{ padding: "1.2rem 1.3rem", display: "grid", gap: "1rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
        <div>
          <h3 style={{ margin: 0, fontSize: "1.14rem", fontWeight: 600 }}>
            Central API Keys Hub ({apiKeys.length})
          </h3>
          <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>
            Mix prepaid USD wallets, timed or sliding expiries, rate overrides, multipliers &amp; dual-channel failover cleanly
          </span>
        </div>
      </div>

      {/* Upstream Bot Channels Status Strip (Vault Root Only) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: "0.65rem" }}>
        {upstreamHealth.map((ch) => (
          <div key={ch.channel} style={{ padding: "0.7rem 0.85rem", borderRadius: "0.6rem", backgroundColor: "var(--paper)", border: "1px solid var(--border-paper)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <div style={{ display: "grid", gap: "0.18rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <strong style={{ fontSize: "0.8rem" }}>{ch.label}</strong>
                <span className="font-mono" style={{ fontSize: "0.68rem", padding: "0.08rem 0.35rem", borderRadius: "999px", backgroundColor: ch.configured ? "rgba(46,68,61,0.14)" : "#FDECEB", color: ch.configured ? "var(--pine)" : "#8C3027" }}>
                  {ch.configured ? ch.tokenPreview : "MISSING"}
                </span>
              </div>
              <span className="font-mono" style={{ fontSize: "0.7rem", color: "var(--slate-muted)" }}>
                Balance: {ch.lastBalanceUsd != null ? `$${ch.lastBalanceUsd}` : ch.freeRequestsLeft != null ? `${ch.freeRequestsLeft} free` : "Probe or search"} · {ch.totalCalls} calls · {ch.totalFailovers} failovers
              </span>
              {ch.lastErrorCode && <span className="font-mono" style={{ fontSize: "0.68rem", color: "#8C3027" }}>Last error: {ch.lastErrorCode}</span>}
            </div>
            {ch.configured && (
              <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.24rem 0.5rem" }} disabled={probing === ch.channel} onClick={() => void handleProbeChannel(ch.channel)}>
                {probing === ch.channel ? "Probing..." : "Check Balance ($0.001)"}
              </button>
            )}
          </div>
        ))}
      </div>

      {error && (
        <div role="alert" style={{ padding: "0.65rem 0.85rem", borderRadius: "0.55rem", backgroundColor: "#FDECEB", color: "#8C3027", fontSize: "0.8rem", fontWeight: 600 }}>
          {error}
        </div>
      )}

      {/* Quick Presets */}
      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
        <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>Quick Templates:</span>
        <button type="button" className="paper-btn" style={{ fontSize: "0.72rem", padding: "0.24rem 0.52rem" }} onClick={() => applyPreset("prepaid10")}>$10 Prepaid Key</button>
        <button type="button" className="paper-btn" style={{ fontSize: "0.72rem", padding: "0.24rem 0.52rem" }} onClick={() => applyPreset("unlimited30")}>30d Unlimited</button>
        <button type="button" className="paper-btn" style={{ fontSize: "0.72rem", padding: "0.24rem 0.52rem" }} onClick={() => applyPreset("trial7")}>7d Safe Trial</button>
        <button type="button" className="paper-btn" style={{ fontSize: "0.72rem", padding: "0.24rem 0.52rem" }} onClick={() => applyPreset("india")}>India Tools Pack</button>
        <button type="button" className="paper-btn" style={{ fontSize: "0.72rem", padding: "0.24rem 0.52rem" }} onClick={() => applyPreset("vip")}>VIP Boosted (10/s)</button>
      </div>

      {/* Master Composable Key Mint Form */}
      <form onSubmit={handleMint} style={{ display: "grid", gap: "0.8rem", padding: "0.95rem 1rem", borderRadius: "0.7rem", backgroundColor: "var(--paper)", border: "1px solid var(--border-paper)" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 165px), 1fr))", gap: "0.65rem" }}>
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Key Name</label>
            <input aria-label="Key name" className="ivory-input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Wallet Mode</label>
            <select aria-label="Wallet mode" className="ivory-input font-mono" value={walletMode} onChange={(e) => setWalletMode(e.target.value as KeyWalletMode)}>
              <option value="standalone">Prepaid Key Wallet ($)</option>
              <option value="unlimited">Unlimited Calls</option>
              <option value="owner">Link Website User Account</option>
            </select>
          </div>
          {walletMode === "standalone" && (
            <div>
              <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Key Budget (USD)</label>
              <input aria-label="Key budget in US dollars" type="number" step="0.01" min="0" className="ivory-input font-mono" value={creditBalance} onChange={(e) => setCreditBalance(e.target.value)} />
            </div>
          )}
          {walletMode === "owner" && (
            <div>
              <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Owner Client</label>
              <select aria-label="Owner client" className="ivory-input font-mono" value={targetClientId} onChange={(e) => setTargetClientId(e.target.value)}>
                <option value="">Select user account...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.clientId} · {c.fullName}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Validity Window</label>
            <select aria-label="Validity window" className="ivory-input font-mono" value={expiryMode} onChange={(e) => setExpiryMode(e.target.value as "fixed" | "sliding" | "never")}>
              <option value="fixed">Fixed Days from Now</option>
              <option value="sliding">Sliding Days (1st Call)</option>
              <option value="never">No Expiry</option>
            </select>
          </div>
          {expiryMode !== "never" && (
            <div>
              <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Days (1–3650)</label>
              <input aria-label="Validity days" type="number" min={1} max={3650} className="ivory-input font-mono" value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
          )}
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Batch Mint Qty</label>
            <input aria-label="Batch mint quantity" type="number" min={1} max={20} className="ivory-input font-mono" value={batchCount} onChange={(e) => setBatchCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
          </div>
        </div>

        {/* Scopes */}
        <div style={{ display: "grid", gap: "0.4rem" }}>
          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", alignItems: "center" }}>
            <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>Scopes ({offers.length}/{OFFER_CATALOG.length}):</span>
            <button type="button" className="paper-btn" style={{ fontSize: "0.68rem", padding: "0.14rem 0.42rem" }} onClick={() => setOffers([...ALL_OFFER_IDS])}>All</button>
            <button type="button" className="paper-btn" style={{ fontSize: "0.68rem", padding: "0.14rem 0.42rem" }} onClick={() => setOffers([...SEARCH_OFFERS])}>Search</button>
            <button type="button" className="paper-btn" style={{ fontSize: "0.68rem", padding: "0.14rem 0.42rem" }} onClick={() => setOffers([...INDIA_TOOL_OFFERS])}>India Tools</button>
          </div>
          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
            {OFFER_CATALOG.map((o) => {
              const checked = offers.includes(o.id);
              return (
                <label key={o.id} style={{ display: "inline-flex", alignItems: "center", gap: "0.28rem", fontSize: "0.72rem", padding: "0.18rem 0.44rem", borderRadius: "0.38rem", border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)", backgroundColor: checked ? "rgba(46, 68, 61, 0.08)" : "var(--ivory)", cursor: "pointer" }}>
                  <input type="checkbox" checked={checked} onChange={() => setOffers((p) => (p.includes(o.id) ? p.filter((x) => x !== o.id) : [...p, o.id]))} style={{ accentColor: "var(--pine)" }} />
                  <span>{o.id}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Collapsible Advanced Quotas, Speed, Channel & Security */}
        <details>
          <summary style={{ cursor: "pointer", fontSize: "0.78rem", fontWeight: 700, color: "var(--slate)" }}>
            Advanced Limits, Speed Overrides, Routing, Security &amp; Status Rules
          </summary>
          <div style={{ display: "grid", gap: "0.65rem", marginBlockStart: "0.65rem" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 145px), 1fr))", gap: "0.55rem" }}>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Monthly Cap ($)</label><input type="number" step="0.01" min="0" className="ivory-input font-mono" placeholder="No cap" value={monthlyCap} onChange={(e) => setMonthlyCap(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Lifetime Cap ($)</label><input type="number" step="0.01" min="0" className="ivory-input font-mono" placeholder="No cap" value={lifetimeCap} onChange={(e) => setLifetimeCap(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Daily Call Cap</label><input type="number" min="1" className="ivory-input font-mono" placeholder="4500 default" value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Max Total Calls</label><input type="number" min="1" className="ivory-input font-mono" placeholder="No cap" value={totalCap} onChange={(e) => setTotalCap(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Max Query Depth</label><input type="number" min="100" max="10000" className="ivory-input font-mono" value={maxQueryLimit} onChange={(e) => setMaxQueryLimit(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Max Batch (1–25)</label><input type="number" min="1" max="25" className="ivory-input font-mono" value={maxBatch} onChange={(e) => setMaxBatch(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Price Multiplier</label><input type="number" step="0.05" min="0.1" max="5" className="ivory-input font-mono" value={multiplier} onChange={(e) => setMultiplier(e.target.value)} /></div>
              <div>
                <label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Upstream Routing</label>
                <select className="ivory-input font-mono" value={channel} onChange={(e) => setChannel(e.target.value as UpstreamChannelPolicy)}>
                  <option value="auto">Auto (App → Primary)</option>
                  <option value="app">App Key Only</option>
                  <option value="personal">Primary API Only</option>
                  <option value="round_robin">Round-Robin Split</option>
                </select>
              </div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Custom req/sec</label><input type="number" min="1" max="50" className="ivory-input font-mono" placeholder="3" value={rateSec} onChange={(e) => setRateSec(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Custom req/min</label><input type="number" min="1" max="3000" className="ivory-input font-mono" placeholder="120" value={rateMin} onChange={(e) => setRateMin(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Custom req/hr</label><input type="number" min="1" max="50000" className="ivory-input font-mono" placeholder="600" value={rateHour} onChange={(e) => setRateHour(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Custom req/day</label><input type="number" min="1" max="500000" className="ivory-input font-mono" placeholder="4500" value={rateDay} onChange={(e) => setRateDay(e.target.value)} /></div>
              <div>
                <label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Initial State</label>
                <select className="ivory-input font-mono" value={initialStatus} onChange={(e) => setInitialStatus(e.target.value as KeyStatusValue)}>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Starts At (Optional)</label><input type="datetime-local" className="ivory-input font-mono" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Status Reason Note</label><input className="ivory-input" placeholder="Optional note for buyer" value={statusNote} onChange={(e) => setStatusNote(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>HTTPS Webhook URL</label><input className="ivory-input" placeholder="https://..." value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} /></div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: "0.55rem" }}>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Allowed IPs / CIDRs (one per line)</label><textarea rows={2} className="ivory-input font-mono" value={ips} onChange={(e) => setIps(e.target.value)} /></div>
              <div><label style={{ fontSize: "0.7rem", fontWeight: 700 }}>Allowed Origins (one per line)</label><textarea rows={2} className="ivory-input font-mono" value={origins} onChange={(e) => setOrigins(e.target.value)} /></div>
            </div>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", fontSize: "0.76rem" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", cursor: "pointer" }}>
                <input type="checkbox" checked={allowBypass} onChange={(e) => setAllowBypass(e.target.checked)} />
                <span>Allow Cache Bypass (live upstream force)</span>
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", cursor: "pointer" }}>
                <input type="checkbox" checked={sandboxMode} onChange={(e) => setSandboxMode(e.target.checked)} />
                <span>Sandbox Mode ($0 synthetic test data)</span>
              </label>
            </div>
          </div>
        </details>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="submit" className="pine-submit-btn" disabled={minting}>
            {minting ? "Minting..." : batchCount > 1 ? `Mint ${batchCount} Isolated API Keys` : "Mint Developer API Key"}
          </button>
        </div>
      </form>

      {batchMinted && (
        <div className="slate-scope" style={{ backgroundColor: "var(--slate)", color: "var(--ivory)", padding: "1rem", borderRadius: "0.75rem", display: "grid", gap: "0.6rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
            <strong className="font-mono" style={{ fontSize: "0.78rem" }}>BATCH MINTED ({batchMinted.length} KEYS — SAVE NOW)</strong>
            <div style={{ display: "flex", gap: "0.4rem" }}>
              <button type="button" className="slate-btn" onClick={() => {
                const csv = ["Name,KeySecret,Mode,Scopes", ...batchMinted.map((b) => `"${b.apiKey.name}","${b.secret}","${b.apiKey.billingMode}","${b.apiKey.allowedOffers.join(" ")}"`)].join("\n");
                downloadFile("oxint-api-keys-batch.csv", csv, "text/csv;charset=utf-8");
              }}>Download CSV</button>
              <button type="button" className="slate-btn" onClick={() => setBatchMinted(null)}>Close</button>
            </div>
          </div>
          <pre style={{ margin: 0, maxBlockSize: "180px", overflow: "auto", fontSize: "0.72rem" }}>
            {batchMinted.map((b) => `${b.apiKey.name}: ${b.secret}`).join("\n")}
          </pre>
        </div>
      )}

      {/* Active & Historic Key Ledger */}
      {apiKeys.length > 0 && (
        <div style={{ display: "grid", gap: "0.7rem" }}>
          {apiKeys.map((k) => {
            const st = k.runtimeStatus || k.status;
            const style = badgeStyle(st);
            const busy = busyId === k.id;
            return (
              <article key={k.id} style={{ padding: "0.9rem 1rem", borderRadius: "0.7rem", border: "1px solid var(--border-paper)", backgroundColor: "var(--paper)", display: "grid", gap: "0.55rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.5rem" }}>
                  <div style={{ display: "grid", gap: "0.28rem" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <strong>{k.name}</strong>
                      <code className="font-mono" style={{ fontSize: "0.74rem", padding: "0.1rem 0.4rem", borderRadius: "0.35rem", backgroundColor: "var(--ivory)", border: "1px solid var(--border-paper)" }}>{k.keyPreview}</code>
                      <span className="font-mono" style={{ fontSize: "0.68rem", fontWeight: 700, padding: "0.1rem 0.45rem", borderRadius: "999px", backgroundColor: style.bg, color: style.color }}>
                        {st.replace(/_/g, " ").toUpperCase()}
                      </span>
                      <span className="font-mono" style={{ fontSize: "0.68rem", fontWeight: 700, padding: "0.1rem 0.45rem", borderRadius: "999px", backgroundColor: "var(--ivory)", border: "1px solid var(--border-paper)" }}>
                        {k.billingMode === "prepaid" ? `PREPAID $${Number(k.creditBalanceUsd ?? 0).toFixed(4)}` : k.billingMode === "unlimited" ? "UNLIMITED" : `CLIENT ${k.clientId}`}
                      </span>
                      <span className="font-mono" style={{ fontSize: "0.68rem", color: "var(--slate-muted)" }}>
                        route:{k.upstreamChannel} · {k.priceMultiplier}x · {k.effectiveRateLimits.perSecond}/s · {k.effectiveRateLimits.perDay}/d
                      </span>
                    </div>
                    <div className="font-mono" style={{ fontSize: "0.71rem", color: "var(--slate-muted)", display: "flex", gap: "0.8rem", flexWrap: "wrap" }}>
                      <span>Calls: {k.totalRequests}{k.maxTotalRequests != null ? `/${k.maxTotalRequests}` : ""}</span>
                      <span>Spent: ${k.totalSpentUsd.toFixed(4)}{k.monthlySpendLimitUsd != null ? ` (M cap $${k.monthlySpendLimitUsd})` : ""}</span>
                      <span>{k.expiresAt ? `Expires ${new Date(k.expiresAt).toLocaleDateString()}` : k.slidingDurationDays ? `${k.slidingDurationDays}d sliding` : "No expiry"}</span>
                      {k.statusReason && <span>Note: {k.statusReason}</span>}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "0.32rem", flexWrap: "wrap" }}>
                    {k.walletMode === "standalone" && (
                      <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} disabled={busy} onClick={() => {
                        const raw = window.prompt("Add USD credits to this key (negative to deduct):", "5");
                        const delta = raw ? Number(raw) : NaN;
                        if (Number.isFinite(delta) && delta !== 0) void patchKey(k.id, { adjustCreditsUsd: delta }, `Updated balance by $${delta}`);
                      }}>+$ Top Up</button>
                    )}
                    <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} disabled={busy} onClick={() => {
                      const next = st === "active" ? "paused" : "active";
                      const reason = next === "paused" ? window.prompt("Optional pause reason shown to buyer:", k.statusReason || "") ?? undefined : null;
                      void patchKey(k.id, { status: next, ...(reason !== undefined ? { statusReason: reason || null } : {}) }, `Key marked ${next}`);
                    }}>{st === "active" ? "Pause" : "Activate"}</button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} disabled={busy} onClick={() => {
                      const reason = window.prompt("Suspension reason shown to buyer (cancel to abort):", k.statusReason || "Suspended pending review");
                      if (reason !== null) void patchKey(k.id, { status: "suspended", statusReason: reason || null }, "Key suspended");
                    }}>Suspend</button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} disabled={busy} onClick={() => startEdit(k)}>{editing === k.id ? "Close Edit" : "Edit Rules"}</button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} disabled={busy} onClick={() => void loadUsage(k.id)}>{usageKeyId === k.id ? "Hide Logs" : "Usage Logs"}</button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} onClick={async () => {
                      try { await navigator.clipboard.writeText(makeHandoverText(k)); onNotify?.("Copied buyer handover note"); } catch { setError("Could not copy to clipboard."); }
                    }}>Copy Handover</button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} onClick={() => {
                      const html = buildBuyerApiKitHtml({ keyName: k.name, allowedOffers: k.allowedOffers, expiresAt: k.expiresAt, billingMode: k.billingMode });
                      const slug = k.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "key";
                      downloadFile(`oxint-${slug}-guide.html`, html, "text/html;charset=utf-8");
                    }}>HTML Kit</button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} disabled={busy} onClick={() => {
                      if (window.confirm(`Rotate secret for ${k.name}?`)) void patchKey(k.id, { rotateSecret: true }, "Secret rotated");
                    }}>Rotate</button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem", color: "#8C3027" }} disabled={busy} onClick={() => {
                      if (window.confirm(`Permanently delete ${k.name}?`)) void deleteKey(k.id);
                    }}>Delete</button>
                  </div>
                </div>

                {editing === k.id && (
                  <div style={{ padding: "0.85rem", borderRadius: "0.6rem", backgroundColor: "var(--ivory)", border: "1px solid var(--border-paper)", display: "grid", gap: "0.65rem" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 155px), 1fr))", gap: "0.5rem" }}>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Name</label><input className="ivory-input" value={editPatch.name ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, name: e.target.value }))} /></div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Status</label>
                        <select className="ivory-input font-mono" value={editPatch.status ?? "active"} onChange={(e) => setEditPatch((p) => ({ ...p, status: e.target.value }))}>
                          <option value="active">active</option><option value="paused">paused</option><option value="suspended">suspended</option><option value="revoked">revoked</option>
                        </select>
                      </div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Status Reason</label><input className="ivory-input" value={editPatch.statusReason ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, statusReason: e.target.value }))} /></div>
                      {k.walletMode === "standalone" && (
                        <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Key Balance ($)</label><input type="number" step="0.0001" min="0" className="ivory-input font-mono" value={editPatch.creditBalanceUsd ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, creditBalanceUsd: e.target.value }))} /></div>
                      )}
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Monthly Cap ($)</label><input type="number" step="0.01" min="0" className="ivory-input font-mono" value={editPatch.monthlySpendLimitUsd ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, monthlySpendLimitUsd: e.target.value }))} /></div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Lifetime Cap ($)</label><input type="number" step="0.01" min="0" className="ivory-input font-mono" value={editPatch.lifetimeSpendLimitUsd ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, lifetimeSpendLimitUsd: e.target.value }))} /></div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Daily Call Cap</label><input type="number" min="1" className="ivory-input font-mono" value={editPatch.dailyRequestLimit ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, dailyRequestLimit: e.target.value }))} /></div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Total Calls Cap</label><input type="number" min="1" className="ivory-input font-mono" value={editPatch.maxTotalRequests ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, maxTotalRequests: e.target.value }))} /></div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Multiplier (0.1–5)</label><input type="number" step="0.05" min="0.1" max="5" className="ivory-input font-mono" value={editPatch.priceMultiplier ?? "1"} onChange={(e) => setEditPatch((p) => ({ ...p, priceMultiplier: e.target.value }))} /></div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Max Depth / Batch</label>
                        <div style={{ display: "flex", gap: "0.3rem" }}>
                          <input type="number" min="100" max="10000" className="ivory-input font-mono" value={editPatch.maxQueryLimit ?? ""} placeholder="10000" onChange={(e) => setEditPatch((p) => ({ ...p, maxQueryLimit: e.target.value }))} />
                          <input type="number" min="1" max="25" className="ivory-input font-mono" value={editPatch.maxBatchSize ?? ""} placeholder="25" onChange={(e) => setEditPatch((p) => ({ ...p, maxBatchSize: e.target.value }))} />
                        </div>
                      </div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Upstream Channel</label>
                        <select className="ivory-input font-mono" value={editPatch.upstreamChannel ?? "auto"} onChange={(e) => setEditPatch((p) => ({ ...p, upstreamChannel: e.target.value }))}>
                          <option value="auto">Auto (App → Primary)</option><option value="app">App Key Only</option><option value="personal">Primary API Only</option><option value="round_robin">Round-Robin</option>
                        </select>
                      </div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Expires At / Sliding Days</label>
                        <div style={{ display: "flex", gap: "0.3rem" }}>
                          <input type="datetime-local" className="ivory-input font-mono" value={editPatch.expiresAt ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, expiresAt: e.target.value }))} />
                          <input type="number" min="1" max="3650" className="ivory-input font-mono" placeholder="Sliding d" value={editPatch.slidingDurationDays ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, slidingDurationDays: e.target.value }))} />
                        </div>
                      </div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Rate (s / m / h / d)</label>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: "0.2rem" }}>
                          <input type="number" placeholder="3" className="ivory-input font-mono" value={editPatch.perSecond ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, perSecond: e.target.value }))} />
                          <input type="number" placeholder="120" className="ivory-input font-mono" value={editPatch.perMinute ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, perMinute: e.target.value }))} />
                          <input type="number" placeholder="600" className="ivory-input font-mono" value={editPatch.perHour ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, perHour: e.target.value }))} />
                          <input type="number" placeholder="4500" className="ivory-input font-mono" value={editPatch.perDay ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, perDay: e.target.value }))} />
                        </div>
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))", gap: "0.5rem" }}>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Allowed IPs / CIDRs</label><textarea rows={2} className="ivory-input font-mono" value={editPatch.allowedIps ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, allowedIps: e.target.value }))} /></div>
                      <div><label style={{ fontSize: "0.68rem", fontWeight: 700 }}>Allowed Origins</label><textarea rows={2} className="ivory-input font-mono" value={editPatch.allowedOrigins ?? ""} onChange={(e) => setEditPatch((p) => ({ ...p, allowedOrigins: e.target.value }))} /></div>
                    </div>
                    <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                      {OFFER_CATALOG.map((o) => {
                        const checked = editOffers.includes(o.id);
                        return (
                          <label key={o.id} style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", fontSize: "0.7rem", padding: "0.15rem 0.4rem", borderRadius: "0.35rem", border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)", backgroundColor: checked ? "rgba(46,68,61,0.08)" : "var(--paper)" }}>
                            <input type="checkbox" checked={checked} onChange={() => setEditOffers((p) => (p.includes(o.id) ? p.filter((x) => x !== o.id) : [...p, o.id]))} />
                            <span>{o.id}</span>
                          </label>
                        );
                      })}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
                      <div style={{ display: "flex", gap: "0.9rem", fontSize: "0.74rem" }}>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}><input type="checkbox" checked={editAllowBypass} onChange={(e) => setEditAllowBypass(e.target.checked)} />Allow Cache Bypass</label>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}><input type="checkbox" checked={editSandbox} onChange={(e) => setEditSandbox(e.target.checked)} />Sandbox Mode</label>
                      </div>
                      <button type="button" className="pine-submit-btn" disabled={busy} onClick={() => {
                        void patchKey(k.id, {
                          name: editPatch.name,
                          status: editPatch.status,
                          statusReason: editPatch.statusReason?.trim() || null,
                          ...(k.walletMode === "standalone" ? { creditBalanceUsd: optNum(editPatch.creditBalanceUsd ?? "") ?? 0 } : {}),
                          monthlySpendLimitUsd: optNum(editPatch.monthlySpendLimitUsd ?? ""),
                          lifetimeSpendLimitUsd: optNum(editPatch.lifetimeSpendLimitUsd ?? ""),
                          dailyRequestLimit: optNum(editPatch.dailyRequestLimit ?? ""),
                          maxTotalRequests: optNum(editPatch.maxTotalRequests ?? ""),
                          maxQueryLimit: optNum(editPatch.maxQueryLimit ?? ""),
                          maxBatchSize: optNum(editPatch.maxBatchSize ?? ""),
                          priceMultiplier: editPatch.priceMultiplier ? Number(editPatch.priceMultiplier) : 1,
                          upstreamChannel: editPatch.upstreamChannel,
                          allowCacheBypass: editAllowBypass,
                          sandboxMode: editSandbox,
                          allowedOffers: editOffers,
                          allowedIps: list(editPatch.allowedIps ?? ""),
                          allowedOrigins: list(editPatch.allowedOrigins ?? ""),
                          customRateLimits: buildRatePayload(editPatch.perSecond ?? "", editPatch.perMinute ?? "", editPatch.perHour ?? "", editPatch.perDay ?? ""),
                          expiresAt: editPatch.expiresAt ? new Date(editPatch.expiresAt).toISOString() : null,
                          slidingDurationDays: optNum(editPatch.slidingDurationDays ?? ""),
                        }, "Key rules updated").then(() => setEditing(null));
                      }}>Save All Rules</button>
                    </div>
                  </div>
                )}

                {usageKeyId === k.id && usageData && (
                  <div style={{ padding: "0.75rem", borderRadius: "0.55rem", backgroundColor: "var(--ivory)", border: "1px solid var(--border-paper)", fontSize: "0.74rem", display: "grid", gap: "0.45rem" }}>
                    <div className="font-mono">
                      30d Calls: <strong>{usageData.stats.totalCalls}</strong> · Billed: <strong>${usageData.stats.totalBilledUsd.toFixed(6)}</strong> · Cache hit: <strong>{(usageData.stats.cacheHitRate * 100).toFixed(1)}%</strong>
                    </div>
                    {usageData.records.length === 0 ? <span style={{ color: "var(--slate-muted)" }}>No recorded attempts in last 30 days.</span> : (
                      <ul style={{ margin: 0, paddingInlineStart: "1.1rem", display: "grid", gap: "0.2rem" }}>
                        {usageData.records.slice(0, 10).map((r) => (
                          <li key={r.requestId} className="font-mono">
                            {r.queryDisplay} · HTTP {r.status} · {r.durationMs}ms · ${r.billedCostUsd.toFixed(6)} · {new Date(r.createdAt).toLocaleString()}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
