"use client";

import { useMemo, useState } from "react";
import { CloseIcon, DownloadIcon, SearchIcon } from "./Icons";

export interface CheckupData {
  account: {
    id: string;
    clientId: string;
    fullName: string;
    email: string;
    label: string;
    codePreview: string;
    source: string;
    active: boolean;
    allowedOffers: string[];
    maxSessions: number;
    creditsUsd: number | null;
    planTier: string;
    passType: string;
    passActive: boolean;
    passExpiresAt: string | null;
    maxQueryLimit: number;
    maxBatchSize: number;
    freeApiKeySlots: number;
    dailyFreeEffectiveLimit: number;
    dailyFreeUsed: number;
    dailyFreeRemaining: number;
    createdAt: string;
  };
  metrics: {
    totalActivityEvents: number;
    totalSearches: number;
    totalBatchSearches: number;
    totalTools: number;
    totalEnriches: number;
    totalDatabasesMatched: number;
    totalRecordsReturned: number;
    totalCacheHits: number;
    totalFreeUnitsUsed: number;
    totalBilledUsd: number;
    totalUpstreamUsd: number;
    grossSearchProfitUsd: number;
    totalOxaPayPaidUsd: number;
    totalOrdersCount: number;
    paidOrdersCount: number;
    totalSavedCount: number;
    activeSavedCount: number;
    totalApiKeysCount: number;
    activeSessionsCount: number;
    lastActivityAt: string | null;
    topQueries: { query: string; count: number }[];
  };
  sessions: {
    sessionId: string;
    ipHash: string;
    userAgentShort: string;
    createdAt: string;
    lastSeenAt: string;
    expiresAt: string;
  }[];
  apiKeys: {
    id: string;
    name: string;
    keyPreview: string;
    keyType: string;
    allowedOffers: string[];
    active: boolean;
    expiresAt: string | null;
    totalRequests: number;
    totalSpentUsd: number;
  }[];
  orders: {
    _id: string;
    purchaseKind?: string;
    planId?: string;
    amountUsd: number;
    bonusUsd?: number;
    creditedUsd?: number;
    status: string;
    createdAt: string;
  }[];
  savedRecords: {
    id: string;
    database: string;
    query: string;
    savedAt: string;
    note: string;
    record: Record<string, unknown>;
    hiddenByUser: boolean;
    updatedAt: string;
  }[];
  history: {
    id: string;
    entryType: "search" | "tool" | "enrich";
    source: "web" | "api";
    apiKeyId: string | null;
    action: string;
    queryDisplay: string;
    rawQuery: string | string[];
    mode: string | null;
    limit: number | null;
    isBatch: boolean;
    totalDatabases: number;
    totalResults: number;
    cacheHits: number;
    usedFreeQuota: number;
    billedCostUsd: number;
    upstreamCostUsd: number;
    ipHash: string;
    userAgentShort: string;
    hiddenByUser: boolean;
    createdAt: string;
    responseSnapshot: unknown;
  }[];
}

interface ClientCheckupPanelProps {
  data: CheckupData;
  onRefresh: () => void;
  onKickSession: (sessionId: string) => void;
  onClose: () => void;
}

type CheckupTab = "activity" | "saved" | "api_keys" | "orders" | "devices";

export function ClientCheckupPanel({
  data,
  onRefresh,
  onKickSession,
  onClose,
}: ClientCheckupPanelProps) {
  const [tab, setTab] = useState<CheckupTab>("activity");
  const [filterText, setFilterText] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "search" | "tool" | "enrich" | "api">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filteredHistory = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return data.history.filter((item) => {
      if (typeFilter === "api" && item.source !== "api") return false;
      if (typeFilter !== "all" && typeFilter !== "api" && item.entryType !== typeFilter) return false;
      if (!q) return true;
      return (
        item.queryDisplay.toLowerCase().includes(q) ||
        item.action.toLowerCase().includes(q) ||
        item.ipHash.toLowerCase().includes(q) ||
        item.userAgentShort.toLowerCase().includes(q)
      );
    });
  }, [data.history, filterText, typeFilter]);

  const filteredSaved = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return data.savedRecords;
    return data.savedRecords.filter(
      (s) =>
        s.query.toLowerCase().includes(q) ||
        s.database.toLowerCase().includes(q) ||
        s.note.toLowerCase().includes(q) ||
        JSON.stringify(s.record).toLowerCase().includes(q)
    );
  }, [data.savedRecords, filterText]);

  function downloadCheckupReport() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `checkup-${data.account.clientId}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const m = data.metrics;
  const a = data.account;

  return (
    <div
      className="ivory-card"
      style={{
        padding: "1.35rem 1.45rem",
        border: "2px solid var(--pine)",
        display: "grid",
        gap: "1.1rem",
        backgroundColor: "var(--ivory)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.75rem" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <span className="font-mono" style={{ fontSize: "0.72rem", fontWeight: 700, padding: "0.14rem 0.48rem", borderRadius: "0.35rem", backgroundColor: "var(--pine)", color: "var(--ivory)" }}>
              FULL CHECKUP · {a.clientId}
            </span>
            <strong style={{ fontSize: "1.2rem" }}>{a.fullName}</strong>
            <span className="font-mono" style={{ fontSize: "0.78rem", color: "var(--slate-muted)" }}>{a.email || "—"}</span>
          </div>
          <div className="font-mono" style={{ fontSize: "0.73rem", color: "var(--slate-muted)", marginBlockStart: "0.28rem", display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <span>Plan: <strong>{a.planTier}</strong></span>
            <span>Pass: <strong>{a.passType}</strong> {a.passActive ? "(Active)" : ""}</span>
            <span>Balance: <strong>{a.creditsUsd === null ? "Unlimited" : `$${a.creditsUsd.toFixed(4)}`}</strong></span>
            <span>Daily Free: <strong>{a.dailyFreeRemaining}/{a.dailyFreeEffectiveLimit}</strong></span>
            <span>Max Depth: <strong>{a.maxQueryLimit.toLocaleString()}</strong> · Batch <strong>{a.maxBatchSize}x</strong></span>
            <span>Joined: {new Date(a.createdAt).toLocaleDateString()}</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
          <button type="button" className="paper-btn" onClick={downloadCheckupReport}>
            <DownloadIcon width={14} height={14} />
            <span>Export JSON</span>
          </button>
          <button type="button" className="paper-btn" onClick={onRefresh}>
            Refresh
          </button>
          <button type="button" className="paper-btn" onClick={onClose}>
            <CloseIcon width={14} height={14} />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* 8-Tile Economics & Telemetry Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: "0.55rem" }}>
        {[
          { label: "Searches / Batch", val: `${m.totalSearches} (${m.totalBatchSearches} batch)` },
          { label: "Tools & Enrich", val: `${m.totalTools + m.totalEnriches}` },
          { label: "Records Returned", val: `${m.totalRecordsReturned.toLocaleString()} (${m.totalDatabasesMatched} DBs)` },
          { label: "Client Billed", val: `$${m.totalBilledUsd.toFixed(4)}` },
          { label: "Upstream Cost", val: `$${m.totalUpstreamUsd.toFixed(4)}` },
          { label: "Net Search Margin", val: `$${m.grossSearchProfitUsd.toFixed(4)}` },
          { label: "OxaPay Deposits", val: `$${m.totalOxaPayPaidUsd.toFixed(2)} (${m.paidOrdersCount} paid)` },
          { label: "Saved / API / Dev", val: `${m.totalSavedCount} / ${m.totalApiKeysCount} / ${m.activeSessionsCount}` },
        ].map((stat) => (
          <div key={stat.label} style={{ padding: "0.55rem 0.7rem", borderRadius: "0.5rem", backgroundColor: "var(--paper)", border: "1px solid var(--border-paper)" }}>
            <div className="font-mono" style={{ fontSize: "0.66rem", color: "var(--slate-muted)", textTransform: "uppercase" }}>
              {stat.label}
            </div>
            <div className="font-mono" style={{ fontSize: "0.86rem", fontWeight: 700, color: "var(--slate)", marginBlockStart: "0.15rem" }}>
              {stat.val}
            </div>
          </div>
        ))}
      </div>

      {m.topQueries.length > 0 && (
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
          <span className="font-mono" style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-muted)" }}>
            TOP QUERIES:
          </span>
          {m.topQueries.map((tq) => (
            <button
              key={tq.query}
              type="button"
              className="entity-chip"
              style={{ fontSize: "0.72rem", cursor: "pointer" }}
              onClick={() => setFilterText(tq.query)}
            >
              {tq.query} ({tq.count}x)
            </button>
          ))}
        </div>
      )}

      {/* Checkup Section Tabs + Filter */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem", borderBottom: "1px solid var(--border-paper)", paddingBottom: "0.65rem" }}>
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
          {(
            [
              ["activity", `Activity Log (${data.history.length})`],
              ["saved", `Saved & Notes (${data.savedRecords.length})`],
              ["api_keys", `API Keys (${data.apiKeys.length})`],
              ["orders", `Orders (${data.orders.length})`],
              ["devices", `Devices (${data.sessions.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={tab === id ? "pine-submit-btn" : "paper-btn"}
              style={{ fontSize: "0.76rem", padding: "0.35rem 0.72rem" }}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {(tab === "activity" || tab === "saved") && (
          <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", flexWrap: "wrap" }}>
            {tab === "activity" && (
              <select
                className="ivory-input font-mono"
                style={{ paddingBlock: "0.3rem", fontSize: "0.75rem", width: "auto" }}
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
              >
                <option value="all">All Events</option>
                <option value="search">Searches Only</option>
                <option value="enrich">Enrichment Only</option>
                <option value="tool">PAN/Address Tools</option>
                <option value="api">API Requests Only</option>
              </select>
            )}
            <div style={{ position: "relative" }}>
              <SearchIcon width={13} height={13} style={{ position: "absolute", insetInlineStart: "0.55rem", insetBlockStart: "50%", transform: "translateY(-50%)", color: "var(--slate-subtle)" }} />
              <input
                type="search"
                className="ivory-input"
                style={{ paddingInlineStart: "1.7rem", paddingBlock: "0.3rem", fontSize: "0.78rem", minInlineSize: "200px" }}
                placeholder="Filter query, IP, note..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>
          </div>
        )}
      </div>

      {/* Tab Content */}
      {tab === "activity" && (
        <div style={{ display: "grid", gap: "0.55rem", maxBlockSize: "480px", overflowY: "auto" }}>
          {filteredHistory.length === 0 ? (
            <div style={{ padding: "1.25rem", textAlign: "center", color: "var(--slate-muted)" }}>
              No recorded activity events matching filter yet.
            </div>
          ) : (
            filteredHistory.map((h) => {
              const expanded = expandedId === h.id;
              return (
                <div
                  key={h.id}
                  style={{
                    padding: "0.65rem 0.85rem",
                    borderRadius: "0.55rem",
                    backgroundColor: "var(--paper)",
                    border: "1px solid var(--border-paper)",
                    display: "grid",
                    gap: "0.4rem",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <span className="font-mono" style={{ fontSize: "0.66rem", fontWeight: 700, padding: "0.1rem 0.42rem", borderRadius: "999px", backgroundColor: h.source === "api" ? "var(--slate)" : "rgba(46, 68, 61, 0.14)", color: h.source === "api" ? "var(--mist)" : "var(--pine)", textTransform: "uppercase" }}>
                        {h.source} · {h.action}
                      </span>
                      <strong className="font-mono" style={{ fontSize: "0.84rem" }}>{h.queryDisplay}</strong>
                      {h.hiddenByUser && (
                        <span className="font-mono" style={{ fontSize: "0.65rem", color: "#9c4221", fontWeight: 700 }}>
                          [USER CLEARED]
                        </span>
                      )}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                      <span className="font-mono" style={{ fontSize: "0.71rem", color: "var(--slate-muted)" }}>
                        {new Date(h.createdAt).toLocaleString()}
                      </span>
                      {h.responseSnapshot !== null && h.responseSnapshot !== undefined && (
                        <button
                          type="button"
                          className="paper-btn"
                          style={{ fontSize: "0.7rem", padding: "0.16rem 0.45rem" }}
                          onClick={() => setExpandedId(expanded ? null : h.id)}
                        >
                          {expanded ? "Hide Snapshot" : "Inspect Result"}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="font-mono" style={{ fontSize: "0.71rem", color: "var(--slate-muted)", display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                    {h.mode && <span>Mode: {h.mode}</span>}
                    {h.limit && <span>Limit: {h.limit}</span>}
                    <span>Hits: {h.totalResults} ({h.totalDatabases} DBs)</span>
                    <span>Free Used: {h.usedFreeQuota}</span>
                    <span>Billed: ${h.billedCostUsd.toFixed(4)}</span>
                    <span>Upstream: ${h.upstreamCostUsd.toFixed(4)}</span>
                    <span>IP: {h.ipHash} · {h.userAgentShort}</span>
                  </div>
                  {expanded && (
                    <pre className="font-mono" style={{ margin: 0, padding: "0.65rem", borderRadius: "0.45rem", backgroundColor: "var(--slate)", color: "var(--mist)", fontSize: "0.72rem", overflowX: "auto", maxBlockSize: "260px" }}>
                      {JSON.stringify(h.responseSnapshot, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === "saved" && (
        <div style={{ display: "grid", gap: "0.55rem", maxBlockSize: "460px", overflowY: "auto" }}>
          {filteredSaved.length === 0 ? (
            <div style={{ padding: "1.25rem", textAlign: "center", color: "var(--slate-muted)" }}>
              No saved records yet for this user.
            </div>
          ) : (
            filteredSaved.map((s) => (
              <div key={s.id} style={{ padding: "0.65rem 0.85rem", borderRadius: "0.55rem", backgroundColor: "var(--paper)", border: "1px solid var(--border-paper)", display: "grid", gap: "0.35rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.4rem" }}>
                  <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", flexWrap: "wrap" }}>
                    <strong className="font-mono" style={{ fontSize: "0.82rem", color: "var(--pine)" }}>{s.database}</strong>
                    <span className="font-mono" style={{ fontSize: "0.75rem" }}>Query: {s.query}</span>
                    {s.hiddenByUser && <span className="font-mono" style={{ fontSize: "0.66rem", color: "#9c4221", fontWeight: 700 }}>[REMOVED BY USER]</span>}
                  </div>
                  <span className="font-mono" style={{ fontSize: "0.7rem", color: "var(--slate-muted)" }}>
                    {new Date(s.updatedAt).toLocaleString()}
                  </span>
                </div>
                {s.note && (
                  <div style={{ fontSize: "0.8rem", padding: "0.3rem 0.5rem", backgroundColor: "rgba(46, 68, 61, 0.08)", borderRadius: "0.35rem" }}>
                    <strong>Note:</strong> {s.note}
                  </div>
                )}
                <pre className="font-mono" style={{ margin: 0, fontSize: "0.71rem", color: "var(--slate-muted)", overflowX: "auto" }}>
                  {JSON.stringify(s.record, null, 2)}
                </pre>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "api_keys" && (
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr><th>Name</th><th>Key</th><th>Mode</th><th>Scopes</th><th>Requests</th><th>Spent</th><th>Expires</th></tr>
            </thead>
            <tbody>
              {data.apiKeys.length === 0 ? (
                <tr><td colSpan={7}>No developer API keys created.</td></tr>
              ) : (
                data.apiKeys.map((ak) => (
                  <tr key={ak.id}>
                    <td>{ak.name}</td>
                    <td className="font-mono">{ak.keyPreview}</td>
                    <td className="font-mono">{ak.keyType} ({ak.active ? "active" : "paused"})</td>
                    <td className="font-mono">{ak.allowedOffers.join(", ")}</td>
                    <td className="font-mono">{ak.totalRequests}</td>
                    <td className="font-mono">${Number(ak.totalSpentUsd || 0).toFixed(4)}</td>
                    <td className="font-mono">{ak.expiresAt ? new Date(ak.expiresAt).toLocaleDateString() : "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "orders" && (
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr><th>Order ID</th><th>Kind</th><th>Plan</th><th>Paid</th><th>Bonus</th><th>Credited</th><th>Status</th><th>Date</th></tr>
            </thead>
            <tbody>
              {data.orders.length === 0 ? (
                <tr><td colSpan={8}>No orders on this account.</td></tr>
              ) : (
                data.orders.map((ord) => (
                  <tr key={ord._id}>
                    <td className="font-mono">{ord._id}</td>
                    <td className="font-mono">{ord.purchaseKind || "custom"}</td>
                    <td className="font-mono">{ord.planId || "—"}</td>
                    <td className="font-mono">${Number(ord.amountUsd || 0).toFixed(2)}</td>
                    <td className="font-mono">${Number(ord.bonusUsd || 0).toFixed(2)}</td>
                    <td className="font-mono">${Number(ord.creditedUsd || 0).toFixed(2)}</td>
                    <td style={{ fontWeight: 700, color: ord.status === "paid" ? "var(--pine)" : "var(--slate)" }}>{ord.status}</td>
                    <td className="font-mono">{new Date(ord.createdAt).toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "devices" && (
        <div style={{ display: "grid", gap: "0.45rem" }}>
          {data.sessions.length === 0 ? (
            <div style={{ padding: "1rem", color: "var(--slate-muted)" }}>No active sessions right now.</div>
          ) : (
            data.sessions.map((s, idx) => (
              <div key={s.sessionId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", padding: "0.55rem 0.75rem", backgroundColor: "var(--paper)", borderRadius: "0.5rem", border: "1px solid var(--border-paper)" }}>
                <span className="font-mono" style={{ fontSize: "0.74rem" }}>
                  #{idx + 1} · IP {s.ipHash} · {s.userAgentShort} · Last seen {new Date(s.lastSeenAt).toLocaleString()}
                </span>
                <button type="button" className="paper-btn" style={{ fontSize: "0.72rem", padding: "0.2rem 0.5rem" }} onClick={() => onKickSession(s.sessionId)}>
                  Sign Out Device
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
