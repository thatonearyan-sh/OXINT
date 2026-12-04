"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ALL_OFFER_IDS,
  FREE_TIER_OFFERS,
  OFFER_CATALOG,
  PACKAGE_PLANS,
  TIME_PASS_PLANS,
  type OfferId,
} from "@/lib/offers";
import { ClientCheckupPanel, type CheckupData } from "./ClientCheckupPanel";
import { CloseIcon, CopyIcon, LayersIcon, SearchIcon } from "./Icons";
import { VoucherVaultPanel } from "./VoucherVaultPanel";

interface VaultSessionInfo {
  sessionId: string;
  userAgentShort: string;
  ipHash: string;
  createdAt: string;
}

interface VaultKeyEntry {
  id: string;
  clientId: string;
  fullName: string;
  email: string;
  label: string;
  codePreview: string;
  allowedOffers: OfferId[];
  maxSessions: number;
  creditsUsd: number | null;
  planTier?: string;
  passType?: "none" | "weekly" | "monthly" | "yearly" | "lifetime";
  passActive?: boolean;
  passExpiresAt?: string | null;
  passDailyLimit?: number | null;
  maxQueryLimit?: number;
  maxBatchSize?: number;
  freeApiKeySlots?: number;
  dailyFreeLimit: number | null;
  dailyFreeEffectiveLimit: number;
  dailyFreeUsed: number;
  dailyFreeRemaining: number;
  active: boolean;
  source: "vault" | "oxapay" | "free";
  buyerEmail?: string | null;
  createdAt: string;
  sessions: VaultSessionInfo[];
}

interface VaultApiKeyEntry {
  id: string;
  ownerKeyId: string;
  clientId: string;
  name: string;
  keyPreview: string;
  keyType: "metered" | "unlimited";
  allowedOffers: OfferId[];
  active: boolean;
  expiresAt: string | null;
  totalRequests: number;
  totalSpentUsd: number;
}

interface VaultFeedEntry {
  id: string;
  ownerKeyId: string;
  clientId: string;
  entryType: "search" | "tool" | "enrich";
  source: "web" | "api";
  action: string;
  queryDisplay: string;
  mode: string | null;
  limit: number | null;
  totalDatabases: number;
  totalResults: number;
  billedCostUsd: number;
  upstreamCostUsd: number;
  usedFreeQuota: number;
  ipHash: string;
  userAgentShort: string;
  hiddenByUser: boolean;
  createdAt: string;
}

interface VaultOrderEntry {
  _id: string;
  orderType?: string;
  clientId?: string;
  fullName?: string;
  email: string;
  amountUsd: number;
  selectedOffers: OfferId[];
  status: string;
  createdAt: string;
}

interface VaultReferralEntry {
  code: string;
  signups: number;
  paidOrders: number;
  revenueUsd: number;
}

async function safeParseJson<T>(res: Response): Promise<T | null> {
  const txt = await res.text();
  try {
    return JSON.parse(txt) as T;
  } catch {
    return null;
  }
}

export function KeyVaultView({ onNotify }: { onNotify?: (msg: string) => void }) {
  const [keys, setKeys] = useState<VaultKeyEntry[]>([]);
  const [apiKeys, setApiKeys] = useState<VaultApiKeyEntry[]>([]);
  const [orders, setOrders] = useState<VaultOrderEntry[]>([]);
  const [referrals, setReferrals] = useState<VaultReferralEntry[]>([]);
  const [globalFreeLimit, setGlobalFreeLimit] = useState(5);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");
  const [newApiTargetKeyId, setNewApiTargetKeyId] = useState("");
  const [newApiName, setNewApiName] = useState("");
  const [newApiType, setNewApiType] = useState<"metered" | "unlimited">("unlimited");
  const [newApiDays, setNewApiDays] = useState(30);
  const [newApiOffers, setNewApiOffers] = useState<OfferId[]>([...ALL_OFFER_IDS]);
  const [mintingApi, setMintingApi] = useState(false);
  const [savingApiId, setSavingApiId] = useState<string | null>(null);
  const [globalFeed, setGlobalFeed] = useState<VaultFeedEntry[]>([]);
  const [showFeed, setShowFeed] = useState(true);
  const [checkupData, setCheckupData] = useState<CheckupData | null>(null);
  const [loadingCheckupId, setLoadingCheckupId] = useState<string | null>(null);

  // Create form fields
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [clientIdInput, setClientIdInput] = useState("");
  const [label, setLabel] = useState("");
  const [customPasscode, setCustomPasscode] = useState("");
  const [maxSessions, setMaxSessions] = useState(2);
  const [creditsInput, setCreditsInput] = useState("");
  const [dailyLimitInput, setDailyLimitInput] = useState("");
  const [selectedOffers, setSelectedOffers] = useState<OfferId[]>(["email", "phone", "identity"]);
  const [mintedBanner, setMintedBanner] = useState<{
    title: string;
    clientId?: string;
    passcode: string;
  } | null>(null);

  // Direct inline editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editClientId, setEditClientId] = useState("");
  const [editOffers, setEditOffers] = useState<OfferId[]>([]);
  const [editMaxSessions, setEditMaxSessions] = useState(2);
  const [editCredits, setEditCredits] = useState("");
  const [editDailyLimit, setEditDailyLimit] = useState("");
  const [editAdjustDelta, setEditAdjustDelta] = useState("");

  const fetchVault = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [res, apiRes, feedRes] = await Promise.all([
        fetch("/api/vault", { cache: "no-store" }),
        fetch("/api/keys?all=1", { cache: "no-store" }),
        fetch("/api/vault/inspect?feed=1", { cache: "no-store" }),
      ]);
      const data = await safeParseJson<{
        ok?: boolean;
        error?: string;
        globalFreeDailyLimit?: number;
        keys?: VaultKeyEntry[];
        orders?: VaultOrderEntry[];
        referrals?: VaultReferralEntry[];
      }>(res);
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || `Failed to load key vault (${res.status}).`);
        return;
      }
      if (typeof data.globalFreeDailyLimit === "number") {
        setGlobalFreeLimit(data.globalFreeDailyLimit);
      }
      setKeys(data.keys || []);
      setOrders(data.orders || []);
      setReferrals(data.referrals || []);

      const apiData = await safeParseJson<{ ok?: boolean; keys?: VaultApiKeyEntry[] }>(apiRes);
      if (apiRes.ok && apiData?.ok) {
        setApiKeys(apiData.keys || []);
      }

      const feedData = await safeParseJson<{ ok?: boolean; feed?: VaultFeedEntry[] }>(feedRes);
      if (feedRes.ok && feedData?.ok) {
        setGlobalFeed(feedData.feed || []);
      }
    } catch {
      setErrorMsg("Network error loading vault.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchVault();
  }, [fetchVault]);

  const filteredKeys = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return keys;
    return keys.filter(
      (k) =>
        (k.clientId || "").toLowerCase().includes(q) ||
        (k.fullName || "").toLowerCase().includes(q) ||
        (k.email || "").toLowerCase().includes(q) ||
        k.label.toLowerCase().includes(q) ||
        k.codePreview.toLowerCase().includes(q) ||
        k.source.toLowerCase().includes(q)
    );
  }, [keys, filterText]);

  function toggleOffer(id: OfferId, setter: React.Dispatch<React.SetStateAction<OfferId[]>>) {
    setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleCreateKey(e: React.FormEvent) {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      setErrorMsg("Client Full Name is required.");
      return;
    }
    if (!email.includes("@")) {
      setErrorMsg("Valid Client Email is required.");
      return;
    }
    if (selectedOffers.length === 0) {
      setErrorMsg("Select at least one offer checkbox.");
      return;
    }
    setCreating(true);
    setErrorMsg(null);
    try {
      const creditsVal = creditsInput.trim() === "" ? null : Number(creditsInput);
      const dailyVal = dailyLimitInput.trim() === "" ? null : Number(dailyLimitInput);
      const res = await fetch("/api/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          clientId: clientIdInput.trim() || undefined,
          label: label.trim() || fullName.trim(),
          customPasscode: customPasscode.trim() || undefined,
          allowedOffers: selectedOffers,
          maxSessions,
          creditsUsd: creditsVal !== null && Number.isFinite(creditsVal) ? creditsVal : null,
          dailyFreeLimit: dailyVal !== null && Number.isFinite(dailyVal) ? dailyVal : null,
        }),
      });
      const data = await safeParseJson<{
        ok?: boolean;
        error?: string;
        passcode?: string;
        key?: { label: string; fullName?: string; clientId?: string };
      }>(res);
      if (!res.ok || !data?.ok || !data.passcode) {
        setErrorMsg(data?.error || `Failed to create key (${res.status}).`);
        return;
      }
      setMintedBanner({
        title: `New Passcode (${data.key?.fullName || data.key?.label || "Client"})`,
        clientId: data.key?.clientId,
        passcode: data.passcode,
      });
      setFullName("");
      setEmail("");
      setClientIdInput("");
      setLabel("");
      setCustomPasscode("");
      setCreditsInput("");
      setDailyLimitInput("");
      onNotify?.("Client passcode created");
      await fetchVault();
    } catch {
      setErrorMsg("Network error creating key.");
    } finally {
      setCreating(false);
    }
  }

  function startEdit(k: VaultKeyEntry) {
    setEditingId(k.id);
    setEditFullName(k.fullName || k.label);
    setEditEmail(k.email || k.buyerEmail || "");
    setEditClientId(k.clientId || "");
    setEditOffers(k.allowedOffers);
    setEditMaxSessions(k.maxSessions);
    setEditCredits(k.creditsUsd === null ? "" : String(k.creditsUsd));
    setEditDailyLimit(k.dailyFreeLimit === null ? "" : String(k.dailyFreeLimit));
    setEditAdjustDelta("");
  }

  async function patchKey(payload: Record<string, unknown>, successMsg: string) {
    setSavingEdit(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/vault", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await safeParseJson<{ ok?: boolean; error?: string; passcode?: string }>(res);
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || "Update failed.");
        return null;
      }
      onNotify?.(successMsg);
      await fetchVault();
      return data;
    } finally {
      setSavingEdit(false);
    }
  }

  async function saveEdit(k: VaultKeyEntry) {
    if (editOffers.length === 0) {
      setErrorMsg("A key must include at least one offer.");
      return;
    }
    const parsedCred = editCredits.trim() === "" ? null : Number(editCredits);
    const parsedDaily = editDailyLimit.trim() === "" ? null : Number(editDailyLimit);
    const result = await patchKey(
      {
        keyId: k.id,
        fullName: editFullName.trim(),
        ...(editEmail.trim() ? { email: editEmail.trim() } : {}),
        clientId: editClientId.trim(),
        allowedOffers: editOffers,
        maxSessions: editMaxSessions,
        creditsUsd: parsedCred !== null && Number.isFinite(parsedCred) ? parsedCred : null,
        dailyFreeLimit: parsedDaily !== null && Number.isFinite(parsedDaily) ? parsedDaily : null,
      },
      "Key updated"
    );
    if (result) {
      setEditingId(null);
    }
  }

  async function applyQuickCreditDelta(k: VaultKeyEntry, deltaUsd: number) {
    await patchKey(
      { keyId: k.id, adjustCreditsUsd: deltaUsd },
      `${deltaUsd >= 0 ? "+" : ""}$${deltaUsd.toFixed(2)} applied to ${k.clientId}`
    );
  }

  async function rotatePasscode(k: VaultKeyEntry) {
    const res = await patchKey(
      { keyId: k.id, rotatePasscode: true },
      `New passcode minted for ${k.clientId}`
    );
    if (res?.passcode) {
      setMintedBanner({
        title: `Rotated Passcode (${k.fullName})`,
        clientId: k.clientId,
        passcode: res.passcode,
      });
    }
  }

  async function kickSession(sessionId: string) {
    const res = await fetch("/api/vault", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    if (!res.ok) {
      setErrorMsg("Failed to sign out device.");
      return;
    }
    onNotify?.("Device signed out");
    await fetchVault();
  }

  async function deleteKey(keyId: string) {
    const res = await fetch("/api/vault", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keyId }),
    });
    if (!res.ok) {
      setErrorMsg("Failed to delete key.");
      return;
    }
    onNotify?.("Key deleted");
    await fetchVault();
  }

  async function applyPresetToKey(k: VaultKeyEntry, kind: "pack" | "pass", id: string) {
    if (kind === "pack") {
      const pack = PACKAGE_PLANS.find((p) => p.id === id);
      if (!pack) return;
      const result = await patchKey(
        {
          keyId: k.id,
          planTier: pack.id,
          passType: "none",
          passDays: null,
          passDailyLimit: null,
          maxSessions: pack.maxSessions,
          dailyFreeLimit: pack.dailyFreeLimit,
          maxQueryLimit: pack.maxQueryLimit,
          maxBatchSize: pack.offers.includes("batch") ? 25 : 1,
          allowedOffers: pack.offers,
          adjustCreditsUsd: pack.includedCreditsUsd,
        },
        `Applied ${pack.name} (+$${pack.includedCreditsUsd}) to ${k.clientId}`
      );
      if (result) setEditingId(null);
      return;
    }

    const pass = TIME_PASS_PLANS.find((p) => p.id === id);
    if (!pass) return;
    const result = await patchKey(
      {
        keyId: k.id,
        planTier: pass.id,
        passType: pass.passType,
        passDays: pass.durationDays,
        passDailyLimit: pass.dailyFairUseLimit,
        maxSessions: pass.maxSessions,
        maxQueryLimit: pass.maxQueryLimit,
        maxBatchSize: pass.maxBatchSize,
        freeApiKeySlots: (k.freeApiKeySlots ?? 0) + pass.freeApiKeySlots,
        allowedOffers: pass.offers,
        ...(pass.bonusCreditsUsd > 0 ? { adjustCreditsUsd: pass.bonusCreditsUsd } : {}),
      },
      `Activated ${pass.name} on ${k.clientId}`
    );
    if (result) setEditingId(null);
  }

  async function handleMintVaultApiKey(e: React.FormEvent) {
    e.preventDefault();
    if (newApiOffers.length === 0) {
      setErrorMsg("Select at least one API service scope.");
      return;
    }
    setMintingApi(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetOwnerKeyId: newApiTargetKeyId || undefined,
          name: newApiName.trim() || "Vault API Key",
          keyType: newApiType,
          durationDays: newApiType === "unlimited" ? Math.max(1, Math.min(3650, newApiDays || 30)) : undefined,
          allowedOffers: newApiOffers,
        }),
      });
      const data = await safeParseJson<{
        ok?: boolean;
        error?: string;
        secret?: string;
        apiKey?: { clientId?: string; name?: string };
      }>(res);
      if (!res.ok || !data?.ok || !data.secret) {
        setErrorMsg(data?.error || `Failed to mint API key (${res.status}).`);
        return;
      }
      setMintedBanner({
        title: `New Developer API Key (${data.apiKey?.name || "API"})`,
        clientId: data.apiKey?.clientId,
        passcode: data.secret,
      });
      setNewApiName("");
      onNotify?.("Developer API key minted");
      await fetchVault();
    } catch {
      setErrorMsg("Network error minting API key.");
    } finally {
      setMintingApi(false);
    }
  }

  async function handleToggleApiKeyActive(ak: VaultApiKeyEntry) {
    setSavingApiId(ak.id);
    try {
      const res = await fetch("/api/keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKeyId: ak.id, active: !ak.active }),
      });
      if (!res.ok) {
        setErrorMsg("Failed to update API key state.");
        return;
      }
      onNotify?.(ak.active ? "API key paused" : "API key activated");
      await fetchVault();
    } finally {
      setSavingApiId(null);
    }
  }

  async function handleRotateApiKeySecret(ak: VaultApiKeyEntry) {
    setSavingApiId(ak.id);
    try {
      const res = await fetch("/api/keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKeyId: ak.id, rotateSecret: true }),
      });
      const data = await safeParseJson<{ ok?: boolean; error?: string; secret?: string }>(res);
      if (!res.ok || !data?.ok || !data.secret) {
        setErrorMsg(data?.error || "Failed to rotate API secret.");
        return;
      }
      setMintedBanner({
        title: `Rotated API Key (${ak.name})`,
        clientId: ak.clientId,
        passcode: data.secret,
      });
      onNotify?.("API secret rotated");
      await fetchVault();
    } finally {
      setSavingApiId(null);
    }
  }

  async function openClientCheckup(keyId: string) {
    setLoadingCheckupId(keyId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/vault/inspect?keyId=${encodeURIComponent(keyId)}`, { cache: "no-store" });
      const data = await safeParseJson<{ ok?: boolean; error?: string } & CheckupData>(res);
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || "Failed to load detailed client checkup.");
        return;
      }
      setCheckupData(data);
      requestAnimationFrame(() => {
        document.getElementById("vault-checkup-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch {
      setErrorMsg("Network error loading client checkup.");
    } finally {
      setLoadingCheckupId(null);
    }
  }

  async function emailClientSummary(k: VaultKeyEntry) {
    setSavingEdit(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/vault/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyId: k.id }),
      });
      const data = await safeParseJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || "Failed to send email to client.");
        return;
      }
      onNotify?.(`Account status emailed to ${k.email || k.clientId}`);
    } catch {
      setErrorMsg("Network error sending email.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteApiKey(apiKeyId: string) {
    setSavingApiId(apiKeyId);
    try {
      const res = await fetch("/api/keys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKeyId }),
      });
      if (!res.ok) {
        setErrorMsg("Failed to delete API key.");
        return;
      }
      onNotify?.("API key revoked");
      await fetchVault();
    } finally {
      setSavingApiId(null);
    }
  }

  return (
    <section className="paper-scope" style={{ display: "grid", gap: "1.4rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
            <LayersIcon width={20} height={20} style={{ color: "var(--pine)" }} />
            <h2 style={{ margin: 0, fontSize: "clamp(1.4rem, 2.5vw, 1.8rem)", fontWeight: 500 }}>
              Access Vault &amp; Client Keys
            </h2>
          </div>
          <span className="font-mono" style={{ fontSize: "0.74rem", color: "var(--slate-muted)" }}>
            Default Free Quota: {globalFreeLimit}/day · Control any client key directly
          </span>
        </div>
        <button type="button" className="paper-btn" onClick={() => void fetchVault()}>
          Refresh ({keys.length})
        </button>
      </div>

      {errorMsg && (
        <div className="ivory-card" role="alert" style={{ padding: "0.9rem 1.1rem", borderColor: "var(--slate)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontWeight: 600, fontSize: "0.88rem" }}>{errorMsg}</span>
          <button type="button" className="paper-btn" onClick={() => setErrorMsg(null)}>Dismiss</button>
        </div>
      )}

      {mintedBanner && (
        <div className="slate-scope" style={{ backgroundColor: "var(--slate)", color: "var(--ivory)", padding: "1.15rem 1.35rem", borderRadius: "0.85rem", border: "1px solid var(--mist)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <div>
              <div className="font-mono" style={{ fontSize: "0.72rem", color: "var(--mist)", textTransform: "uppercase" }}>
                {mintedBanner.title} {mintedBanner.clientId ? `· ${mintedBanner.clientId}` : ""}
              </div>
              <div className="font-mono" style={{ fontSize: "1.35rem", fontWeight: 700, letterSpacing: "0.06em", marginBlockStart: "0.2rem" }}>
                {mintedBanner.passcode}
              </div>
            </div>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button
                type="button"
                className="slate-btn"
                onClick={() => {
                  navigator.clipboard?.writeText(
                    `${mintedBanner.clientId ? `Client ID: ${mintedBanner.clientId}\n` : ""}Passcode: ${mintedBanner.passcode}`
                  );
                  onNotify?.("Credentials copied");
                }}
              >
                <CopyIcon width={14} height={14} />
                <span>Copy</span>
              </button>
              <button type="button" className="slate-btn" onClick={() => setMintedBanner(null)}>
                <CloseIcon width={14} height={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Client Key Form */}
      <form className="ivory-card" onSubmit={handleCreateKey} style={{ padding: "1.25rem 1.4rem", display: "grid", gap: "1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
          <strong style={{ fontSize: "1rem" }}>Generate Client Key</strong>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.25rem 0.6rem" }} onClick={() => setSelectedOffers([...ALL_OFFER_IDS])}>
              Select All
            </button>
            <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.25rem 0.6rem" }} onClick={() => setSelectedOffers([...FREE_TIER_OFFERS])}>
              Free Tier (No Batch/Exports)
            </button>
            <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.25rem 0.6rem" }} onClick={() => setSelectedOffers([])}>
              Clear
            </button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 175px), 1fr))", gap: "0.7rem" }}>
          <div>
            <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>Full Name *</label>
            <input type="text" required className="ivory-input" placeholder="e.g. Rohan Sharma" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>Email *</label>
            <input type="email" required className="ivory-input" placeholder="client@domain.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>Client ID (opt.)</label>
            <input type="text" className="ivory-input font-mono" placeholder="Auto CL-XXXXXX" value={clientIdInput} onChange={(e) => setClientIdInput(e.target.value)} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>Custom Code (opt.)</label>
            <input type="text" className="ivory-input font-mono" placeholder="Auto OX-..." value={customPasscode} onChange={(e) => setCustomPasscode(e.target.value)} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>Daily Free Quota</label>
            <input type="number" min={0} max={1000} className="ivory-input font-mono" placeholder={`Default (${globalFreeLimit}/day)`} value={dailyLimitInput} onChange={(e) => setDailyLimitInput(e.target.value)} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>Credits USD</label>
            <input type="number" step="0.01" min={0} className="ivory-input font-mono" placeholder="Blank = Unlimited" value={creditsInput} onChange={(e) => setCreditsInput(e.target.value)} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>Max Logins</label>
            <input type="number" min={0} max={25} className="ivory-input font-mono" value={maxSessions} onChange={(e) => setMaxSessions(Number(e.target.value))} />
          </div>
          <div>
            <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, marginBlockEnd: "0.28rem" }}>Note / Tag (opt.)</label>
            <input type="text" className="ivory-input" placeholder="e.g. VIP Reseller" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
        </div>

        <div>
          <span style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, marginBlockEnd: "0.45rem" }}>
            Allowed Offers ({selectedOffers.length}/{OFFER_CATALOG.length})
          </span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 200px), 1fr))", gap: "0.5rem" }}>
            {OFFER_CATALOG.map((offer) => {
              const checked = selectedOffers.includes(offer.id);
              return (
                <label
                  key={offer.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.55rem",
                    padding: "0.52rem 0.68rem",
                    borderRadius: "0.55rem",
                    border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)",
                    backgroundColor: checked ? "rgba(46, 68, 61, 0.08)" : "var(--paper)",
                    cursor: "pointer",
                    fontSize: "0.81rem",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleOffer(offer.id, setSelectedOffers)}
                    style={{ accentColor: "var(--pine)", inlineSize: "16px", blockSize: "16px" }}
                  />
                  <span style={{ fontWeight: 600 }}>{offer.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="submit" className="pine-submit-btn" disabled={creating}>
            <SearchIcon width={15} height={15} />
            <span>{creating ? "Creating..." : "Create Client Key"}</span>
          </button>
        </div>
      </form>

      {/* Active Keys Ledger */}
      <div style={{ display: "grid", gap: "0.85rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 500 }}>
            Client Accounts ({filteredKeys.length})
          </h3>
          {keys.length > 0 && (
            <div className="input-slot" style={{ inlineSize: "250px" }}>
              <input
                type="text"
                className={`ivory-input ${filterText ? "has-clear" : ""}`}
                placeholder="Search Client ID, name, email..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                style={{ paddingBlock: "0.35rem", fontSize: "0.82rem" }}
              />
              {filterText && (
                <span className="input-actions">
                  <button type="button" className="input-icon-btn" aria-label="Clear filter" onClick={() => setFilterText("")}>
                    <CloseIcon width={13} height={13} />
                  </button>
                </span>
              )}
            </div>
          )}
        </div>

        {loading && keys.length === 0 ? (
          <div className="ivory-card" style={{ padding: "1.5rem", color: "var(--slate-muted)" }}>Loading keys...</div>
        ) : filteredKeys.length === 0 ? (
          <div className="ivory-card" style={{ padding: "2rem", textAlign: "center", color: "var(--slate-muted)" }}>
            {keys.length === 0 ? "No client keys yet." : "No matching client keys."}
          </div>
        ) : (
          filteredKeys.map((k) => {
            const isEditing = editingId === k.id;
            return (
              <article key={k.id} className="ivory-card" style={{ padding: "1.1rem 1.25rem", display: "grid", gap: "0.75rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.65rem" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <code className="font-mono" style={{ fontSize: "0.74rem", fontWeight: 700, padding: "0.14rem 0.48rem", borderRadius: "0.35rem", backgroundColor: "var(--slate)", color: "var(--mist)" }}>
                        {k.clientId}
                      </code>
                      <strong style={{ fontSize: "1rem" }}>{k.fullName || k.label}</strong>
                      <code className="font-mono" style={{ fontSize: "0.75rem", padding: "0.12rem 0.45rem", borderRadius: "0.35rem", backgroundColor: "var(--paper)", border: "1px solid var(--border-paper)" }}>
                        {k.codePreview}
                      </code>
                      <span style={{ fontSize: "0.71rem", fontWeight: 700, padding: "0.12rem 0.48rem", borderRadius: "999px", backgroundColor: k.active ? "rgba(46, 68, 61, 0.14)" : "rgba(35, 52, 64, 0.12)", color: k.active ? "var(--pine)" : "var(--slate)" }}>
                        {k.active ? "Active" : "Paused"}
                      </span>
                      {k.passType && k.passType !== "none" && (
                        <span className="font-mono" style={{ fontSize: "0.69rem", fontWeight: 700, padding: "0.12rem 0.48rem", borderRadius: "999px", backgroundColor: k.passActive ? "var(--slate)" : "rgba(35, 52, 64, 0.12)", color: k.passActive ? "var(--mist)" : "var(--slate-muted)", textTransform: "uppercase" }}>
                          {k.passType} {k.passActive ? "Pass" : "Expired"}
                        </span>
                      )}
                      {k.planTier && k.planTier !== "free" && (
                        <span className="font-mono" style={{ fontSize: "0.69rem", color: "var(--pine)", fontWeight: 700 }}>
                          {k.planTier}
                        </span>
                      )}
                      <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>
                        {k.source}
                      </span>
                    </div>

                    <div className="font-mono" style={{ fontSize: "0.75rem", color: "var(--slate-muted)", marginBlockStart: "0.3rem", display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                      <span>{k.email || "no-email"}</span>
                      <span>
                        Free today: <strong>{k.dailyFreeRemaining}/{k.dailyFreeEffectiveLimit}</strong>
                      </span>
                      <span style={{ color: "var(--pine)", fontWeight: 700 }}>
                        Balance: {k.creditsUsd === null ? "Unlimited" : `$${k.creditsUsd.toFixed(4)}`}
                      </span>
                      <span>
                        Sessions: {k.sessions.length}/{k.maxSessions === 0 ? "∞" : k.maxSessions}
                      </span>
                      {(k.freeApiKeySlots ?? 0) > 0 && (
                        <span>API Slots: {k.freeApiKeySlots}</span>
                      )}
                    </div>

                    {!isEditing && (
                      <div className="entity-chip-wrap" style={{ marginBlockStart: "0.45rem" }}>
                        {k.allowedOffers.map((o) => (
                          <span key={o} className="entity-chip" style={{ fontSize: "0.69rem", padding: "0.12rem 0.42rem" }}>
                            {o}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: "0.38rem", flexWrap: "wrap" }}>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }} disabled={savingEdit} onClick={() => void applyQuickCreditDelta(k, 1)}>
                      +$1
                    </button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }} disabled={savingEdit} onClick={() => void applyQuickCreditDelta(k, 5)}>
                      +$5
                    </button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }} disabled={savingEdit} onClick={() => void applyQuickCreditDelta(k, -1)}>
                      -$1
                    </button>
                    {k.dailyFreeUsed > 0 && (
                      <button
                        type="button"
                        className="paper-btn"
                        style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }}
                        disabled={savingEdit}
                        onClick={() => void patchKey({ keyId: k.id, resetDailyFreeUsed: true }, `Reset free quota for ${k.clientId}`)}
                      >
                        Reset Free
                      </button>
                    )}
                    <button
                      type="button"
                      className="pine-submit-btn"
                      style={{ fontSize: "0.74rem", padding: "0.28rem 0.58rem" }}
                      disabled={loadingCheckupId === k.id}
                      onClick={() => void openClientCheckup(k.id)}
                    >
                      {loadingCheckupId === k.id ? "Loading..." : "Full Checkup"}
                    </button>
                    <button
                      type="button"
                      className="paper-btn"
                      style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }}
                      onClick={() => (isEditing ? setEditingId(null) : startEdit(k))}
                    >
                      {isEditing ? "Cancel" : "Edit / Upgrade"}
                    </button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }} disabled={savingEdit} onClick={() => void rotatePasscode(k)}>
                      New Code
                    </button>
                    {k.email && (
                      <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }} disabled={savingEdit} onClick={() => void emailClientSummary(k)}>
                        Email Status
                      </button>
                    )}
                    <button
                      type="button"
                      className="paper-btn"
                      style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }}
                      disabled={savingEdit}
                      onClick={() => void patchKey({ keyId: k.id, active: !k.active }, k.active ? "Key paused" : "Key resumed")}
                    >
                      {k.active ? "Pause" : "Resume"}
                    </button>
                    <button type="button" className="paper-btn" style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }} onClick={() => void deleteKey(k.id)}>
                      Delete
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div style={{ paddingTop: "0.7rem", borderTop: "1px solid var(--border-paper)", display: "grid", gap: "0.75rem" }}>
                    <div style={{ display: "grid", gap: "0.35rem" }}>
                      <span className="font-mono" style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-muted)", textTransform: "uppercase" }}>
                        One-Click Package / Pass Presets (adds pack credits &amp; sets limits)
                      </span>
                      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                        {PACKAGE_PLANS.map((pack) => (
                          <button
                            key={pack.id}
                            type="button"
                            className="paper-btn"
                            disabled={savingEdit}
                            style={{ fontSize: "0.72rem", padding: "0.22rem 0.52rem" }}
                            onClick={() => void applyPresetToKey(k, "pack", pack.id)}
                          >
                            {pack.name} (${pack.priceUsd})
                          </button>
                        ))}
                        {TIME_PASS_PLANS.map((pass) => (
                          <button
                            key={pass.id}
                            type="button"
                            className="paper-btn"
                            disabled={savingEdit}
                            style={{ fontSize: "0.72rem", padding: "0.22rem 0.52rem", borderColor: "var(--pine)", color: "var(--pine)" }}
                            onClick={() => void applyPresetToKey(k, "pass", pass.id)}
                          >
                            {pass.name} (${pass.priceUsd})
                          </button>
                        ))}
                        {k.passType && k.passType !== "none" && (
                          <button
                            type="button"
                            className="paper-btn"
                            disabled={savingEdit}
                            style={{ fontSize: "0.72rem", padding: "0.22rem 0.52rem" }}
                            onClick={() =>
                              void patchKey(
                                { keyId: k.id, passType: "none", passDays: null, passDailyLimit: null },
                                `Cleared time pass on ${k.clientId}`
                              )
                            }
                          >
                            Clear Pass
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
                      <button
                        type="button"
                        className="paper-btn"
                        style={{ fontSize: "0.72rem", padding: "0.22rem 0.52rem" }}
                        onClick={() => setEditOffers([...ALL_OFFER_IDS])}
                      >
                        Full Access
                      </button>
                      <button
                        type="button"
                        className="paper-btn"
                        style={{ fontSize: "0.72rem", padding: "0.22rem 0.52rem" }}
                        onClick={() =>
                          setEditOffers((prev) => Array.from(new Set([...prev, "batch", "exports"])))
                        }
                      >
                        + Unlock Batch &amp; Exports
                      </button>
                      <button
                        type="button"
                        className="paper-btn"
                        style={{ fontSize: "0.72rem", padding: "0.22rem 0.52rem" }}
                        onClick={() => setEditOffers([...FREE_TIER_OFFERS])}
                      >
                        Reset to Free Tier
                      </button>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 165px), 1fr))", gap: "0.6rem" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.22rem" }}>Full Name</label>
                        <input type="text" className="ivory-input" value={editFullName} onChange={(e) => setEditFullName(e.target.value)} />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.22rem" }}>Email</label>
                        <input type="email" className="ivory-input" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.22rem" }}>Client ID</label>
                        <input type="text" className="ivory-input font-mono" value={editClientId} onChange={(e) => setEditClientId(e.target.value)} />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.22rem" }}>Max Logins</label>
                        <input type="number" min={0} max={25} className="ivory-input font-mono" value={editMaxSessions} onChange={(e) => setEditMaxSessions(Number(e.target.value))} />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.22rem" }}>Credits USD (blank = Unlim.)</label>
                        <input type="number" step="0.01" min={0} className="ivory-input font-mono" placeholder="Unlimited" value={editCredits} onChange={(e) => setEditCredits(e.target.value)} />
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.22rem" }}>Daily Free Limit (blank = Global)</label>
                        <input type="number" min={0} max={1000} className="ivory-input font-mono" placeholder={`Global (${globalFreeLimit})`} value={editDailyLimit} onChange={(e) => setEditDailyLimit(e.target.value)} />
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
                      <input
                        type="number"
                        step="0.5"
                        className="ivory-input font-mono"
                        style={{ maxInlineSize: "170px", paddingBlock: "0.35rem" }}
                        placeholder="Adjust +/- USD (e.g. -2)"
                        value={editAdjustDelta}
                        onChange={(e) => setEditAdjustDelta(e.target.value)}
                      />
                      <button
                        type="button"
                        className="paper-btn"
                        disabled={savingEdit || !editAdjustDelta.trim()}
                        onClick={() => {
                          const d = Number(editAdjustDelta);
                          if (Number.isFinite(d) && d !== 0) {
                            void applyQuickCreditDelta(k, d);
                            setEditAdjustDelta("");
                          }
                        }}
                      >
                        Apply +/- Balance
                      </button>
                      {k.sessions.length > 0 && (
                        <button
                          type="button"
                          className="paper-btn"
                          disabled={savingEdit}
                          onClick={() => void patchKey({ keyId: k.id, kickAllSessions: true }, "All sessions signed out")}
                        >
                          Kick All Sessions
                        </button>
                      )}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 195px), 1fr))", gap: "0.45rem" }}>
                      {OFFER_CATALOG.map((offer) => {
                        const checked = editOffers.includes(offer.id);
                        return (
                          <label
                            key={offer.id}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "0.45rem",
                              padding: "0.42rem 0.6rem",
                              borderRadius: "0.45rem",
                              border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)",
                              backgroundColor: checked ? "rgba(46, 68, 61, 0.08)" : "var(--paper)",
                              cursor: "pointer",
                              fontSize: "0.78rem",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleOffer(offer.id, setEditOffers)}
                              style={{ accentColor: "var(--pine)" }}
                            />
                            <span>{offer.label}</span>
                          </label>
                        );
                      })}
                    </div>

                    <div style={{ display: "flex", justifyContent: "flex-end" }}>
                      <button type="button" className="pine-submit-btn" disabled={savingEdit} onClick={() => void saveEdit(k)}>
                        {savingEdit ? "Saving..." : "Save Changes"}
                      </button>
                    </div>
                  </div>
                )}

                {k.sessions.length > 0 && (
                  <div style={{ display: "grid", gap: "0.35rem", paddingBlockStart: "0.55rem", borderBlockStart: "1px solid var(--border-paper)" }}>
                    {k.sessions.map((s, idx) => (
                      <div key={s.sessionId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", fontSize: "0.76rem", flexWrap: "wrap" }}>
                        <span className="font-mono" style={{ color: "var(--slate-muted)" }}>
                          #{idx + 1} · {s.ipHash} · {s.userAgentShort} · {new Date(s.createdAt).toLocaleString()}
                        </span>
                        <button type="button" className="paper-btn" style={{ padding: "0.18rem 0.5rem", fontSize: "0.72rem" }} onClick={() => void kickSession(s.sessionId)}>
                          Sign Out Device
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Developer API Keys Mint & Ledger */}
      <div className="ivory-card" style={{ padding: "1.2rem 1.3rem", display: "grid", gap: "0.95rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.12rem", fontWeight: 500 }}>
              Developer API Keys ({apiKeys.length})
            </h3>
            <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>
              Mint complimentary Unlimited or Metered ox_live_... keys · Enforces 3/s · 120/m · 600/h · 4,500/24h
            </span>
          </div>
        </div>

        <form onSubmit={handleMintVaultApiKey} style={{ display: "grid", gap: "0.75rem", padding: "0.85rem 0.95rem", borderRadius: "0.65rem", backgroundColor: "var(--paper)", border: "1px solid var(--border-paper)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))", gap: "0.65rem" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.73rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Owner Client</label>
              <select className="ivory-input font-mono" value={newApiTargetKeyId} onChange={(e) => setNewApiTargetKeyId(e.target.value)}>
                <option value="">Vault Root (ROOT)</option>
                {keys.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.clientId} · {k.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.73rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Key Name</label>
              <input className="ivory-input" placeholder="Partner Automation Key" value={newApiName} onChange={(e) => setNewApiName(e.target.value)} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.73rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Key Mode</label>
              <select className="ivory-input font-mono" value={newApiType} onChange={(e) => setNewApiType(e.target.value as "metered" | "unlimited")}>
                <option value="unlimited">Unlimited (Rate-Limited)</option>
                <option value="metered">Metered (Owner Balance)</option>
              </select>
            </div>
            {newApiType === "unlimited" && (
              <div>
                <label style={{ display: "block", fontSize: "0.73rem", fontWeight: 700, marginBlockEnd: "0.2rem" }}>Duration (Days)</label>
                <input type="number" min={1} max={3650} className="ivory-input font-mono" value={newApiDays} onChange={(e) => setNewApiDays(Number(e.target.value) || 30)} />
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
            <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>Scopes:</span>
            {OFFER_CATALOG.map((o) => {
              const checked = newApiOffers.includes(o.id);
              return (
                <label key={o.id} style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.73rem", padding: "0.2rem 0.45rem", borderRadius: "0.4rem", border: checked ? "1px solid var(--pine)" : "1px solid var(--border-paper)", backgroundColor: checked ? "rgba(46, 68, 61, 0.08)" : "var(--ivory)", cursor: "pointer" }}>
                  <input type="checkbox" checked={checked} onChange={() => toggleOffer(o.id, setNewApiOffers)} style={{ accentColor: "var(--pine)" }} />
                  <span>{o.id}</span>
                </label>
              );
            })}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="submit" className="pine-submit-btn" disabled={mintingApi}>
              {mintingApi ? "Minting API Key..." : "Mint Developer API Key"}
            </button>
          </div>
        </form>

        {apiKeys.length > 0 && (
          <div className="table-scroll">
            <table className="ledger-table">
              <thead>
                <tr><th>Owner</th><th>Name</th><th>Key</th><th>Mode</th><th>Usage</th><th>Expires</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {apiKeys.map((ak) => (
                  <tr key={ak.id}>
                    <td className="font-mono">{ak.clientId}</td>
                    <td>{ak.name}</td>
                    <td className="font-mono">{ak.keyPreview}</td>
                    <td className="font-mono" style={{ fontWeight: 700, color: ak.keyType === "unlimited" ? "var(--pine)" : "var(--slate)" }}>
                      {ak.keyType} ({ak.active ? "active" : "paused"})
                    </td>
                    <td className="font-mono">{ak.totalRequests} req · ${Number(ak.totalSpentUsd || 0).toFixed(4)}</td>
                    <td className="font-mono">{ak.expiresAt ? new Date(ak.expiresAt).toLocaleDateString() : "—"}</td>
                    <td>
                      <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                        <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} disabled={savingApiId === ak.id} onClick={() => void handleToggleApiKeyActive(ak)}>
                          {ak.active ? "Pause" : "Resume"}
                        </button>
                        <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} disabled={savingApiId === ak.id} onClick={() => void handleRotateApiKeySecret(ak)}>
                          Rotate
                        </button>
                        <button type="button" className="paper-btn" style={{ fontSize: "0.7rem", padding: "0.2rem 0.45rem" }} disabled={savingApiId === ak.id} onClick={() => void handleDeleteApiKey(ak.id)}>
                          Revoke
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {orders.length > 0 && (
        <div className="ivory-card" style={{ padding: "1.1rem 1.25rem", display: "grid", gap: "0.6rem" }}>
          <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 500 }}>Recent OxaPay &amp; Voucher Orders ({orders.length})</h3>
          <div className="table-scroll">
            <table className="ledger-table">
              <thead>
                <tr><th>Order</th><th>Type</th><th>Client</th><th>Email</th><th>Amount</th><th>Status</th><th>Offers</th></tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord._id}>
                    <td className="font-mono">{ord._id}</td>
                    <td className="font-mono">{ord.orderType || "new"}</td>
                    <td className="font-mono">{ord.clientId || ord.fullName || "—"}</td>
                    <td>{ord.email || "—"}</td>
                    <td className="font-mono">${Number(ord.amountUsd || 0).toFixed(2)}</td>
                    <td style={{ fontWeight: 700, color: ord.status === "paid" ? "var(--pine)" : "var(--slate)" }}>{ord.status}</td>
                    <td className="font-mono">{(ord.selectedOffers || []).join(", ") || "top-up"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <VoucherVaultPanel onNotify={onNotify} />

      {checkupData && (
        <div id="vault-checkup-panel">
          <ClientCheckupPanel
            data={checkupData}
            onRefresh={() => void openClientCheckup(checkupData.account.id)}
            onKickSession={(sid) => void kickSession(sid).then(() => openClientCheckup(checkupData.account.id))}
            onClose={() => setCheckupData(null)}
          />
        </div>
      )}

      {/* Platform-Wide Live Activity Audit Feed */}
      <div className="ivory-card" style={{ padding: "1.15rem 1.3rem", display: "grid", gap: "0.75rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 500 }}>
              Platform Activity Feed ({globalFeed.length} recent events)
            </h3>
            <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>
              Every web search, API request, PAN decode, DNS/IP/IFSC lookup across all accounts
            </span>
          </div>
          <button type="button" className="paper-btn" style={{ fontSize: "0.75rem" }} onClick={() => setShowFeed((p) => !p)}>
            {showFeed ? "Hide Feed" : "Show Feed"}
          </button>
        </div>

        {showFeed && (
          <div className="table-scroll" style={{ maxBlockSize: "340px" }}>
            <table className="ledger-table">
              <thead>
                <tr><th>Time</th><th>Client</th><th>Channel</th><th>Target Query</th><th>Hits</th><th>Billed</th><th>Upstream</th><th>Inspect</th></tr>
              </thead>
              <tbody>
                {globalFeed.length === 0 ? (
                  <tr><td colSpan={8}>No activity recorded yet.</td></tr>
                ) : (
                  globalFeed.map((ev) => (
                    <tr key={ev.id}>
                      <td className="font-mono" style={{ whiteSpace: "nowrap" }}>{new Date(ev.createdAt).toLocaleString()}</td>
                      <td className="font-mono" style={{ fontWeight: 700 }}>{ev.clientId}</td>
                      <td className="font-mono">{ev.source} · {ev.action}</td>
                      <td className="font-mono">{ev.queryDisplay}</td>
                      <td className="font-mono">{ev.totalResults} ({ev.totalDatabases} DB)</td>
                      <td className="font-mono">${ev.billedCostUsd.toFixed(4)}</td>
                      <td className="font-mono">${ev.upstreamCostUsd.toFixed(4)}</td>
                      <td>
                        {ev.ownerKeyId && ev.ownerKeyId !== "root" && ev.ownerKeyId !== "global" ? (
                          <button
                            type="button"
                            className="paper-btn"
                            style={{ fontSize: "0.69rem", padding: "0.18rem 0.45rem" }}
                            onClick={() => void openClientCheckup(ev.ownerKeyId)}
                          >
                            Checkup
                          </button>
                        ) : (
                          <span className="font-mono" style={{ fontSize: "0.69rem", color: "var(--slate-muted)" }}>{ev.ipHash}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Campaign / Referral Attribution Leaderboard */}
      <div className="ivory-card" style={{ padding: "1.25rem 1.35rem" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            marginBlockEnd: "0.85rem",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "1.02rem" }}>
              Campaign &amp; Referral Attribution (<code>?ref=CODE</code>)
            </h3>
            <p style={{ margin: "0.2rem 0 0", fontSize: "0.8rem", color: "var(--slate-muted)" }}>
              Signups and completed paid checkouts attributed via campaign links such as{" "}
              <code>https://oxint.in/?ref=LAUNCH</code>.
            </p>
          </div>
          <span className="pill-tag tabular-nums">{referrals.length} active codes</span>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table className="result-table">
            <thead>
              <tr>
                <th>Referral Code</th>
                <th>Free Signups</th>
                <th>Paid Orders</th>
                <th>Attributed Revenue</th>
                <th>Share URL</th>
              </tr>
            </thead>
            <tbody>
              {referrals.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ color: "var(--slate-muted)" }}>
                    No <code>?ref=</code> campaign signups or paid orders recorded yet.
                  </td>
                </tr>
              ) : (
                referrals.map((ref) => (
                  <tr key={ref.code}>
                    <td className="font-mono" style={{ fontWeight: 700 }}>
                      {ref.code}
                    </td>
                    <td className="tabular-nums">{ref.signups}</td>
                    <td className="tabular-nums">{ref.paidOrders}</td>
                    <td className="font-mono tabular-nums" style={{ fontWeight: 700 }}>
                      ${ref.revenueUsd.toFixed(2)}
                    </td>
                    <td className="font-mono" style={{ fontSize: "0.78rem", color: "var(--slate-muted)" }}>
                      https://oxint.in/?ref={ref.code}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
