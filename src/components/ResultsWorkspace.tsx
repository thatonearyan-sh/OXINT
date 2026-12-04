"use client";

import { memo, useDeferredValue, useMemo, useRef, useState } from "react";
import { resultsToCredsTxt, resultsToCsv } from "@/lib/export";
import { analyzeResultsIntelligence, buildMarkdownDossier, isPivotableField, maskSensitiveValue } from "@/lib/intel";
import { analyzePan, isLikelyPan } from "@/lib/pan";
import type { NormalizedQueryResult, SearchApiResponse } from "@/lib/types";
import {
  BookmarkIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  DocumentIcon,
  DownloadIcon,
  FilterIcon,
  GlobeIcon,
  LayersIcon,
  PivotIcon,
} from "./Icons";

export interface SavedRecordItem {
  id: string;
  query: string;
  database: string;
  savedAt: string;
  record: Record<string, string>;
  note?: string;
}

interface ResultsWorkspaceProps {
  response: SearchApiResponse;
  onSaveRecord: (item: SavedRecordItem) => void;
  onPivotSearch: (value: string) => void;
  onDecodePan?: (pan: string) => void;
  onEnrichEntity?: (kind: "ip" | "domain", value: string) => void;
  onForceRefresh?: (query: string) => void;
  onNotify?: (msg: string) => void;
  canExport?: boolean;
  savedIds: Set<string>;
  maskPii: boolean;
}

type ViewMode = "cards" | "creds" | "table" | "json";

const IPV4_EXACT_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

function extractDomainCandidate(field: string, val: string): string | null {
  if (!/^(site|url|link|domain|leaksite|host)$/i.test(field)) return null;
  const clean = val.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0].split(":")[0];
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(clean) && !IPV4_EXACT_RE.test(clean)) {
    return clean;
  }
  return null;
}

function extractStealerBadges(rec: Record<string, string>): { label: string; value: string }[] {
  const badges: { label: string; value: string }[] = [];
  for (const [k, v] of Object.entries(rec)) {
    if (!v || v === "—") continue;
    if (/^(ip|ipaddress)$/i.test(k)) badges.push({ label: "IP", value: v });
    else if (/^(os|osversion|system)$/i.test(k)) badges.push({ label: "OS", value: v });
    else if (/^(hwid|machineid|computername|pcname)$/i.test(k)) badges.push({ label: "Host", value: v });
    else if (/^(logdate|stealerdate|date)$/i.test(k)) badges.push({ label: "Log", value: v });
    else if (/^(url|link)$/i.test(k)) badges.push({ label: "URL", value: v.replace(/^https?:\/\//, "").slice(0, 28) });
    if (badges.length >= 3) break;
  }
  return badges;
}

function downloadBlob(content: string, mime: string, filename: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function makeRecordId(query: string, database: string, record: Record<string, string>): string {
  return `${query}::${database}::${JSON.stringify(record)}`;
}

export const ResultsWorkspace = memo(function ResultsWorkspace({
  response,
  onSaveRecord,
  onPivotSearch,
  onDecodePan,
  onEnrichEntity,
  onForceRefresh,
  onNotify,
  canExport = true,
  savedIds,
  maskPii,
}: ResultsWorkspaceProps) {
  const [selectedQueryIdx, setSelectedQueryIdx] = useState(0);
  const [filterText, setFilterText] = useState("");
  const deferredFilter = useDeferredValue(filterText);
  const [viewMode, setViewMode] = useState<ViewMode>("cards");
  const [sortCol, setSortCol] = useState<string>("Database");
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [showAllCols, setShowAllCols] = useState<boolean>(false);
  const [collapsedDbs, setCollapsedDbs] = useState<Set<string>>(() => new Set());
  const [dbVisibleCounts, setDbVisibleCounts] = useState<Record<string, number>>({});
  const [tableVisibleLimit, setTableVisibleLimit] = useState(100);
  const [inspectedCell, setInspectedCell] = useState<{ field: string; value: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);

  const safeIndex = selectedQueryIdx < response.results.length ? selectedQueryIdx : 0;
  const activeResult: NormalizedQueryResult | undefined = response.results[safeIndex];

  const inlinePan = useMemo(() => {
    const raw = activeResult?.query?.trim() ?? "";
    if (!isLikelyPan(raw)) return null;
    const outcome = analyzePan(raw);
    return outcome.ok && outcome.analysis ? outcome.analysis : null;
  }, [activeResult]);

  const filteredDatabases = useMemo(() => {
    if (!activeResult) return [];
    const term = deferredFilter.trim().toLowerCase();
    if (!term) return activeResult.databases;

    return activeResult.databases
      .map((db) => {
        if (db.database.toLowerCase().includes(term) || db.infoLeak.toLowerCase().includes(term)) {
          return db;
        }
        const matchedRecords = db.records.filter((rec) =>
          Object.entries(rec).some(
            ([k, v]) => k.toLowerCase().includes(term) || v.toLowerCase().includes(term)
          )
        );
        return matchedRecords.length > 0 ? { ...db, records: matchedRecords, count: matchedRecords.length } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [activeResult, deferredFilter]);

  const credentialPairs = useMemo(() => {
    if (!activeResult) return [];
    return analyzeResultsIntelligence([{ ...activeResult, databases: filteredDatabases }]).credentialPairs;
  }, [activeResult, filteredDatabases]);

  const { prioritizedColumns, hiddenColumnCount } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const db of filteredDatabases) {
      for (const rec of db.records.slice(0, 100)) {
        Object.keys(rec).forEach((k) => counts.set(k, (counts.get(k) || 0) + 1));
      }
    }
    const PRIORITY_RE =
      /^(email|password|phone|mobile|ip|fullname|firstname|nickname|login|username|leaksite|url|link|site|address|city|country)/i;
    const allSorted = Array.from(counts.entries())
      .sort((a, b) => {
        const pa = PRIORITY_RE.test(a[0]) ? 0 : 1;
        const pb = PRIORITY_RE.test(b[0]) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return b[1] - a[1];
      })
      .map(([col]) => col);

    const visible = showAllCols ? allSorted : allSorted.slice(0, 8);
    return {
      prioritizedColumns: visible,
      hiddenColumnCount: Math.max(0, allSorted.length - visible.length),
    };
  }, [filteredDatabases, showAllCols]);

  const sortedTableRows = useMemo(() => {
    const rows = filteredDatabases.flatMap((db) =>
      db.records.map((rec) => ({ database: db.database, rec }))
    );
    return rows.sort((a, b) => {
      const va = sortCol === "Database" ? a.database : (a.rec[sortCol] ?? "");
      const vb = sortCol === "Database" ? b.database : (b.rec[sortCol] ?? "");
      const cmp = va.localeCompare(vb, undefined, { numeric: true, sensitivity: "base" });
      return sortAsc ? cmp : -cmp;
    });
  }, [filteredDatabases, sortCol, sortAsc]);

  function toggleSort(col: string) {
    if (sortCol === col) {
      setSortAsc((prev) => !prev);
    } else {
      setSortCol(col);
      setSortAsc(true);
    }
  }

  async function handleCopy(key: string, val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      onNotify?.("Copied to clipboard");
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1300);
    } catch {
      // Clipboard blocked
    }
  }

  function toggleDbCollapse(dbName: string) {
    setCollapsedDbs((prev) => {
      const next = new Set(prev);
      if (next.has(dbName)) next.delete(dbName);
      else next.add(dbName);
      return next;
    });
  }

  function handleExport(format: "csv" | "json" | "md" | "txt") {
    const ts = Date.now();
    if (format === "md") {
      downloadBlob(buildMarkdownDossier(response.results), "text/markdown;charset=utf-8", `oxint-dossier-${ts}.md`);
      onNotify?.("Exported Markdown");
    } else if (format === "csv") {
      downloadBlob(resultsToCsv(response.results, true), "text/csv;charset=utf-8", `oxint-export-${ts}.csv`);
      onNotify?.("Exported CSV");
    } else if (format === "json") {
      downloadBlob(JSON.stringify(response.results, null, 2), "application/json", `oxint-export-${ts}.json`);
      onNotify?.("Exported JSON");
    } else {
      const creds = resultsToCredsTxt(response.results);
      if (!creds) {
        onNotify?.("No credentials found");
        return;
      }
      downloadBlob(creds, "text/plain;charset=utf-8", `oxint-creds-${ts}.txt`);
      onNotify?.("Exported creds.txt");
    }
  }

  if (!activeResult) return null;

  const totalHitsAll = response.results.reduce((acc, r) => acc + r.totalResults, 0);
  const totalDbsAll = response.results.reduce((acc, r) => acc + r.totalDatabases, 0);
  const visibleTableRows = sortedTableRows.slice(0, tableVisibleLimit);

  return (
    <section className="paper-scope" style={{ marginBlockEnd: "2.5rem" }}>
      {/* KPI Summary Strip */}
      <div className="kpi-grid" style={{ marginBlockEnd: "1.25rem" }}>
        <div className="ivory-card" style={{ padding: "1rem 1.15rem" }}>
          <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", color: "var(--slate-muted)" }}>
            Sources
          </div>
          <div className="font-serif tabular-nums" style={{ fontSize: "1.6rem", fontWeight: 500 }}>
            {totalDbsAll}
          </div>
        </div>
        <div className="ivory-card" style={{ padding: "1rem 1.15rem" }}>
          <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", color: "var(--slate-muted)" }}>
            Records
          </div>
          <div className="font-serif tabular-nums" style={{ fontSize: "1.6rem", fontWeight: 500 }}>
            {totalHitsAll}
          </div>
        </div>
        <div className="ivory-card" style={{ padding: "1rem 1.15rem" }}>
          <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", color: "var(--slate-muted)" }}>
            Time
          </div>
          <div className="font-serif tabular-nums" style={{ fontSize: "1.6rem", fontWeight: 500 }}>
            {response.totalTimeSec.toFixed(3)}s
          </div>
        </div>
        <div className="ivory-card" style={{ padding: "1rem 1.15rem" }}>
          <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", color: "var(--slate-muted)" }}>
            Cost
          </div>
          <div className="font-serif tabular-nums" style={{ fontSize: "1.45rem", fontWeight: 500, color: "var(--pine)" }}>
            {response.cacheHits === response.count
              ? "Previous result · $0"
              : `$${response.totalCostUsd.toFixed(4)}`}
          </div>
          {typeof response.freeRequestsLeft === "number" && (
            <div style={{ fontSize: "0.74rem", color: "var(--slate-muted)" }}>
              Free left: {response.freeRequestsLeft}
            </div>
          )}
        </div>
      </div>

      {/* Batch Query Switcher */}
      {response.results.length > 1 && (
        <div className="paper-tab-bar" role="tablist" aria-label="Batch query targets" style={{ marginBlockEnd: "1rem" }}>
          {response.results.map((res, idx) => (
            <button
              key={`${res.query}-${idx}`}
              type="button"
              role="tab"
              aria-selected={safeIndex === idx}
              className="paper-tab-btn"
              onClick={() => {
                setSelectedQueryIdx(idx);
                setInspectedCell(null);
              }}
            >
              <span className="font-mono" style={{ fontSize: "0.79rem" }}>
                {res.query}
              </span>
              <span
                className="tabular-nums"
                style={{
                  fontSize: "0.7rem",
                  padding: "0.05rem 0.42rem",
                  borderRadius: "999px",
                  backgroundColor: safeIndex === idx ? "rgba(255,252,245,0.22)" : "var(--paper)",
                }}
              >
                {res.totalResults}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Filter + View Mode + Export Toolbar */}
      <div
        className="ivory-card"
        style={{
          padding: "0.8rem 1rem",
          marginBlockEnd: "0.9rem",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: "1 1 240px", minInlineSize: 0 }}>
          <FilterIcon width={18} height={18} style={{ color: "var(--pine)", flexShrink: 0 }} />
          <div className="input-slot">
            <input
              ref={filterInputRef}
              type="text"
              className={`ivory-input ${filterText ? "has-clear" : ""}`}
              placeholder="Filter results..."
              aria-label="Filter loaded results"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              style={{ paddingBlock: "0.4rem", fontSize: "0.86rem" }}
            />
            {filterText && (
              <span className="input-actions">
                <button
                  type="button"
                  className="input-icon-btn"
                  aria-label="Clear filter"
                  onClick={() => {
                    setFilterText("");
                    filterInputRef.current?.focus();
                  }}
                >
                  <CloseIcon width={14} height={14} />
                </button>
              </span>
            )}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.4rem" }}>
          <div className="paper-tab-bar" role="tablist" aria-label="View mode" style={{ paddingBottom: 0 }}>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "cards"}
              className="paper-tab-btn"
              onClick={() => setViewMode("cards")}
            >
              <LayersIcon width={14} height={14} />
              <span>Cards</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "creds"}
              className="paper-tab-btn"
              onClick={() => setViewMode("creds")}
            >
              <span>Creds ({credentialPairs.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "table"}
              className="paper-tab-btn"
              onClick={() => setViewMode("table")}
            >
              <DocumentIcon width={14} height={14} />
              <span>Table</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "json"}
              className="paper-tab-btn"
              onClick={() => setViewMode("json")}
            >
              <span>JSON</span>
            </button>
          </div>

          {canExport && (
            <>
              <button type="button" className="paper-btn" onClick={() => handleExport("csv")}>
                <DownloadIcon width={14} height={14} />
                <span>CSV</span>
              </button>
              <button type="button" className="paper-btn" onClick={() => handleExport("json")}>
                <DownloadIcon width={14} height={14} />
                <span>JSON</span>
              </button>
              <button type="button" className="paper-btn" onClick={() => handleExport("md")}>
                <DocumentIcon width={14} height={14} />
                <span>MD</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Effective Query Meta Banner */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.5rem",
          marginBlockEnd: "1rem",
          fontSize: "0.82rem",
          color: "var(--slate-muted)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "0.55rem" }}>
          <span>
            Target: <code className="font-mono">{activeResult.effectiveQuery}</code>
            {activeResult.cached ? " • Previous result · $0" : ` • $${activeResult.billedCostUsd.toFixed(4)}`}
            {maskPii && " • PII Masked"}
          </span>
          {activeResult.cached && onForceRefresh && (
            <button
              type="button"
              className="paper-btn"
              style={{ padding: "0.18rem 0.55rem", fontSize: "0.73rem" }}
              onClick={() => onForceRefresh(activeResult.query)}
            >
              Search again
            </button>
          )}
        </div>
        <span>
          {filteredDatabases.length} of {activeResult.totalDatabases} sources
        </span>
      </div>

      {/* Inline PAN Structural Card when searching a valid Indian PAN */}
      {inlinePan && (
        <div
          className="slate-scope"
          style={{
            backgroundColor: "var(--slate)",
            color: "var(--ivory)",
            borderRadius: "0.85rem",
            padding: "1.1rem 1.2rem",
            marginBlockEnd: "1rem",
            border: "1px solid var(--border-slate)",
          }}
        >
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
              <div
                className="font-mono"
                style={{ fontSize: "0.7rem", letterSpacing: "0.08em", color: "var(--mist)", textTransform: "uppercase" }}
              >
                PAN Format
              </div>
              <div className="font-serif" style={{ fontSize: "1.3rem", fontWeight: 500 }}>
                {maskPii ? `${inlinePan.alphaSeries}${inlinePan.holderTypeCode}****${inlinePan.checkDigit}` : inlinePan.formatted} — {inlinePan.holderTypeFull}
              </div>
            </div>
            {onDecodePan && (
              <button type="button" className="slate-btn" onClick={() => onDecodePan(inlinePan.pan)}>
                <DocumentIcon width={14} height={14} />
                <span>Open Tools</span>
              </button>
            )}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 125px), 1fr))",
              gap: "0.6rem",
            }}
          >
            {[
              { k: "Category (4th)", v: `${inlinePan.holderTypeCode} — ${inlinePan.holderTypeShort}` },
              { k: "Initial (5th)", v: `${inlinePan.nameChar} (${inlinePan.holderTypeCode === "P" ? "Surname" : "Entity"})` },
              { k: "Series (1–3)", v: inlinePan.alphaSeries },
              { k: "Sequence (6–9)", v: maskPii ? "••••" : inlinePan.numericPart },
              { k: "Check (10th)", v: inlinePan.checkDigit },
            ].map((cell) => (
              <div
                key={cell.k}
                style={{
                  padding: "0.65rem 0.75rem",
                  borderRadius: "0.55rem",
                  backgroundColor: "rgba(255, 252, 245, 0.06)",
                  border: "1px solid rgba(255, 252, 245, 0.14)",
                }}
              >
                <div className="font-mono" style={{ fontSize: "0.66rem", color: "var(--mist)", textTransform: "uppercase" }}>
                  {cell.k}
                </div>
                <div className="font-mono" style={{ fontSize: "0.85rem", fontWeight: 600, marginBlockStart: "0.15rem" }}>
                  {cell.v}
                </div>
              </div>
            ))}
          </div>

          <p style={{ margin: "0.75rem 0 0", fontSize: "0.77rem", color: "rgba(255, 252, 245, 0.72)" }}>
            Checks format only; it does not verify the holder’s identity.
          </p>
        </div>
      )}

      {/* Empty State */}
      {filteredDatabases.length === 0 ? (
        <div className="ivory-card" style={{ padding: "2.5rem 1.5rem", textAlign: "center" }}>
          <h2 style={{ margin: "0 0 0.35rem", fontSize: "1.35rem", fontWeight: 500 }}>
            {activeResult.empty ? "No breach hits" : "No matching rows"}
          </h2>
          <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--slate-muted)" }}>
            {activeResult.empty
              ? inlinePan
                ? "Try searching a phone number or email instead."
                : "Try Raw mode or include the country code on phones."
              : "Clear the filter above."}
          </p>
        </div>
      ) : viewMode === "json" ? (
        <div className="ivory-card" style={{ padding: "1.1rem 1.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBlockEnd: "0.65rem" }}>
            <strong style={{ fontSize: "0.9rem" }}>JSON</strong>
            <button
              type="button"
              className="paper-btn"
              onClick={() => void handleCopy("raw-json", JSON.stringify(activeResult, null, 2))}
            >
              <CopyIcon width={14} height={14} />
              <span>{copiedKey === "raw-json" ? "Copied ✓" : "Copy JSON"}</span>
            </button>
          </div>
          <pre
            className="font-mono"
            style={{
              margin: 0,
              padding: "0.9rem",
              borderRadius: "0.6rem",
              backgroundColor: "var(--paper)",
              border: "1px solid var(--border-paper)",
              fontSize: "0.79rem",
              overflowX: "auto",
              maxBlockSize: "65vh",
            }}
          >
            {JSON.stringify(activeResult, null, 2)}
          </pre>
        </div>
      ) : viewMode === "creds" ? (
        credentialPairs.length === 0 ? (
          <div className="ivory-card" style={{ padding: "2rem", textAlign: "center", color: "var(--slate-muted)" }}>
            No credential pairs found.
          </div>
        ) : (
          <div style={{ display: "grid", gap: "0.65rem" }}>
            {canExport && (
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button type="button" className="paper-btn" onClick={() => handleExport("txt")} style={{ fontSize: "0.76rem", padding: "0.28rem 0.65rem" }}>
                  <DownloadIcon width={13} height={13} />
                  <span>Download creds.txt</span>
                </button>
              </div>
            )}
            <div className="table-scroll" role="region" aria-label="Credentials table" tabIndex={0}>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Site / Domain</th>
                    <th>Login</th>
                    <th>Password / Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {credentialPairs.slice(0, 200).map((pair, cIdx) => {
                    const pKey = `cred-p-${cIdx}`;
                    const lKey = `cred-l-${cIdx}`;
                    const shownLogin = maskPii ? maskSensitiveValue("Email", pair.login) : pair.login;
                    const shownPass = maskPii ? maskSensitiveValue("Password", pair.password) : pair.password;
                    return (
                      <tr key={`${pair.database}-${pair.site}-${pair.login}-${cIdx}`}>
                        <td style={{ fontWeight: 600, color: "var(--pine)" }} title={pair.database}>
                          {pair.database}
                        </td>
                        <td title={pair.site}>{pair.site}</td>
                        <td>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                            <button
                              type="button"
                              onClick={() => void handleCopy(lKey, pair.login)}
                              style={{ background: "transparent", border: 0, padding: 0, cursor: "pointer", fontFamily: "var(--font-mono), monospace", fontSize: "0.79rem", color: "inherit", minBlockSize: "auto" }}
                            >
                              {copiedKey === lKey ? "Copied ✓" : shownLogin}
                            </button>
                            {pair.login !== "—" && (
                              <button
                                type="button"
                                className="entity-action-btn"
                                title="Pivot search login"
                                onClick={() => onPivotSearch(pair.login)}
                              >
                                <PivotIcon width={12} height={12} />
                              </button>
                            )}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                            <button
                              type="button"
                              onClick={() => void handleCopy(pKey, pair.password)}
                              style={{ background: "transparent", border: 0, padding: 0, cursor: "pointer", fontFamily: "var(--font-mono), monospace", fontSize: "0.79rem", color: "inherit", minBlockSize: "auto" }}
                            >
                              {copiedKey === pKey ? "Copied ✓" : shownPass}
                            </button>
                            {!pair.isHashed && (
                              <button
                                type="button"
                                className="entity-action-btn"
                                title="Reverse-search this password"
                                onClick={() => onPivotSearch(pair.password)}
                              >
                                <PivotIcon width={12} height={12} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : viewMode === "table" ? (
        <div style={{ display: "grid", gap: "0.6rem", minInlineSize: 0 }}>
          {inspectedCell && (
            <div
              className="ivory-card"
              style={{
                padding: "0.65rem 0.9rem",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.75rem",
                flexWrap: "wrap",
              }}
            >
              <div style={{ minInlineSize: 0, flex: 1 }}>
                <span className="font-mono" style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--pine)", textTransform: "uppercase" }}>
                  {inspectedCell.field}
                </span>
                <div className="font-mono" style={{ fontSize: "0.84rem", overflowWrap: "anywhere" }}>
                  {maskPii ? maskSensitiveValue(inspectedCell.field, inspectedCell.value) : inspectedCell.value}
                </div>
              </div>
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <button
                  type="button"
                  className="paper-btn"
                  style={{ padding: "0.24rem 0.6rem", fontSize: "0.75rem" }}
                  onClick={() => void handleCopy("inspect-val", inspectedCell.value)}
                >
                  Copy
                </button>
                {isPivotableField(inspectedCell.field, inspectedCell.value) && (
                  <button
                    type="button"
                    className="paper-btn"
                    style={{ padding: "0.24rem 0.6rem", fontSize: "0.75rem" }}
                    onClick={() => onPivotSearch(inspectedCell.value)}
                  >
                    Pivot
                  </button>
                )}
                <button
                  type="button"
                  className="paper-btn"
                  style={{ padding: "0.24rem 0.5rem", fontSize: "0.75rem" }}
                  onClick={() => setInspectedCell(null)}
                  aria-label="Close cell preview"
                >
                  <CloseIcon width={13} height={13} />
                </button>
              </div>
            </div>
          )}

          {(hiddenColumnCount > 0 || showAllCols) && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <span style={{ fontSize: "0.76rem", color: "var(--slate-muted)" }}>
                Showing {visibleTableRows.length} of {sortedTableRows.length} rows (click cell to inspect/copy)
              </span>
              <button
                type="button"
                className="paper-btn"
                style={{ padding: "0.28rem 0.65rem", fontSize: "0.76rem" }}
                onClick={() => setShowAllCols((p) => !p)}
              >
                {showAllCols ? "Compact Columns (Top 8)" : `Show All Columns (+${hiddenColumnCount})`}
              </button>
            </div>
          )}

          <div className="table-scroll" role="region" aria-label="Sortable leak records table" tabIndex={0}>
            <table className="ledger-table">
              <thead>
                <tr>
                  {["Database", ...prioritizedColumns].map((col) => {
                    const isSorted = sortCol === col;
                    return (
                      <th key={col}>
                        <button
                          type="button"
                          onClick={() => toggleSort(col)}
                          style={{
                            background: "transparent",
                            border: 0,
                            padding: 0,
                            font: "inherit",
                            color: isSorted ? "var(--pine)" : "inherit",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.3rem",
                            minBlockSize: "auto",
                          }}
                        >
                          <span>{col}</span>
                          {isSorted && <span>{sortAsc ? "↑" : "↓"}</span>}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleTableRows.map(({ database, rec }, rIdx) => (
                  <tr key={`${database}-${rIdx}`}>
                    <td style={{ fontWeight: 600, color: "var(--pine)" }} title={database}>
                      {database}
                    </td>
                    {prioritizedColumns.map((col) => {
                      const val = rec[col] ?? "";
                      const displayVal = val ? (maskPii ? maskSensitiveValue(col, val) : val) : "";
                      const cKey = `tbl-${database}-${rIdx}-${col}`;
                      const canPivot = val && isPivotableField(col, val);
                      const isPanVal = Boolean(val && onDecodePan && isLikelyPan(val));
                      return (
                        <td key={col} title={maskPii ? undefined : val}>
                          {val ? (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", maxInlineSize: "230px" }}>
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectedCell({ field: col, value: val });
                                  void handleCopy(cKey, val);
                                }}
                                title="Click to inspect & copy"
                                style={{
                                  background: "transparent",
                                  border: 0,
                                  padding: 0,
                                  textAlign: "left",
                                  cursor: "pointer",
                                  color: "inherit",
                                  fontFamily: "var(--font-mono), monospace",
                                  fontSize: "0.79rem",
                                  minBlockSize: "auto",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  maxInlineSize: "175px",
                                }}
                              >
                                {copiedKey === cKey ? "Copied ✓" : displayVal}
                              </button>
                              {isPanVal && onDecodePan && (
                                <button
                                  type="button"
                                  className="entity-action-btn"
                                  aria-label="Decode PAN structure"
                                  onClick={() => onDecodePan(val.trim().toUpperCase())}
                                >
                                  <DocumentIcon width={12} height={12} />
                                </button>
                              )}
                              {canPivot && (
                                <button
                                  type="button"
                                  className="entity-action-btn"
                                  title="Pivot search"
                                  onClick={() => onPivotSearch(val)}
                                >
                                  <PivotIcon width={12} height={12} />
                                </button>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: "var(--slate-subtle)" }}>—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {sortedTableRows.length > tableVisibleLimit && (
            <div style={{ display: "flex", justifyContent: "center", gap: "0.5rem" }}>
              <button
                type="button"
                className="paper-btn"
                onClick={() => setTableVisibleLimit((prev) => prev + 100)}
              >
                Show next 100 ({sortedTableRows.length - tableVisibleLimit} remaining)
              </button>
              <button
                type="button"
                className="paper-btn"
                onClick={() => setTableVisibleLimit(sortedTableRows.length)}
              >
                Show all
              </button>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: "grid", gap: "1rem" }}>
          {filteredDatabases.length > 1 && (
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.45rem" }}>
              <button
                type="button"
                className="paper-btn"
                style={{ padding: "0.26rem 0.65rem", fontSize: "0.76rem" }}
                onClick={() => {
                  if (collapsedDbs.size === filteredDatabases.length) {
                    setCollapsedDbs(new Set());
                  } else {
                    setCollapsedDbs(new Set(filteredDatabases.map((d) => d.database)));
                  }
                }}
              >
                {collapsedDbs.size === filteredDatabases.length ? "Expand all sources" : "Collapse all"}
              </button>
            </div>
          )}

          {filteredDatabases.map((db) => {
            const isCollapsed = collapsedDbs.has(db.database);
            const visibleLimit = dbVisibleCounts[db.database] ?? 50;
            const visibleRecords = db.records.slice(0, visibleLimit);
            const hasMoreRecords = db.records.length > visibleLimit;
            const totalMatchedLabel =
              db.count > db.records.length
                ? `${db.records.length} of ${db.count} total`
                : `${db.records.length} ${db.records.length === 1 ? "record" : "records"}`;

            return (
              <article key={db.database} className="ivory-card" style={{ padding: "clamp(1rem, 2.5vw, 1.3rem)" }}>
                <header
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.5rem",
                    marginBlockEnd: isCollapsed ? 0 : "0.65rem",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => toggleDbCollapse(db.database)}
                    style={{
                      background: "transparent",
                      border: 0,
                      padding: 0,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.45rem",
                      color: "inherit",
                      textAlign: "left",
                      minBlockSize: "auto",
                    }}
                    aria-expanded={!isCollapsed}
                  >
                    <h3 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 500 }}>{db.database}</h3>
                    <span style={{ fontSize: "0.78rem", color: "var(--slate-subtle)" }}>
                      {isCollapsed ? "▸" : "▾"}
                    </span>
                  </button>
                  <span
                    className="tabular-nums"
                    style={{
                      fontSize: "0.76rem",
                      fontWeight: 700,
                      padding: "0.2rem 0.62rem",
                      borderRadius: "999px",
                      backgroundColor: "var(--paper)",
                      border: "1px solid var(--border-paper)",
                      color: "var(--pine)",
                    }}
                  >
                    {totalMatchedLabel}
                  </span>
                </header>

                {!isCollapsed && (
                  <>
                    {db.infoLeak && (
                      <details style={{ marginBlockEnd: "0.95rem" }}>
                        <summary className="faq-summary" style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--pine)", minBlockSize: "28px", justifyContent: "flex-start" }}>
                          <span>Source info</span>
                          <ChevronDownIcon width={14} height={14} className="faq-chevron" />
                        </summary>
                        <p
                          style={{
                            margin: "0.5rem 0 0",
                            padding: "0.7rem 0.9rem",
                            borderRadius: "0.55rem",
                            backgroundColor: "var(--paper)",
                            border: "1px solid var(--border-paper)",
                            fontSize: "0.84rem",
                            color: "var(--slate-muted)",
                          }}
                        >
                          {db.infoLeak}
                        </p>
                      </details>
                    )}

                    <div style={{ display: "grid", gap: "0.9rem" }}>
                      {visibleRecords.map((rec, idx) => {
                        const recId = makeRecordId(activeResult.query, db.database, rec);
                        const isSaved = savedIds.has(recId);
                        const stealerBadges = extractStealerBadges(rec);
                        return (
                          <div
                            key={idx}
                            style={{
                              padding: "0.95rem",
                              borderRadius: "0.65rem",
                              border: "1px solid var(--border-paper)",
                              backgroundColor: "rgba(245, 241, 232, 0.45)",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: "0.5rem",
                                marginBlockEnd: "0.65rem",
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "0.4rem" }}>
                                <span className="font-mono" style={{ fontSize: "0.73rem", fontWeight: 700, color: "var(--slate-subtle)" }}>
                                  #{idx + 1}
                                </span>
                                {stealerBadges.map((b) => (
                                  <span
                                    key={`${b.label}-${b.value}`}
                                    className="font-mono"
                                    style={{
                                      fontSize: "0.68rem",
                                      padding: "0.1rem 0.42rem",
                                      borderRadius: "999px",
                                      backgroundColor: "rgba(169, 201, 213, 0.25)",
                                      border: "1px solid rgba(35, 52, 64, 0.16)",
                                      color: "var(--slate)",
                                    }}
                                  >
                                    {b.label}: {maskPii && b.label === "IP" ? maskSensitiveValue("IP", b.value) : b.value}
                                  </span>
                                ))}
                              </div>
                              <button
                                type="button"
                                className="paper-btn"
                                aria-pressed={isSaved}
                                onClick={() =>
                                  onSaveRecord({
                                    id: recId,
                                    query: activeResult.query,
                                    database: db.database,
                                    savedAt: new Date().toISOString(),
                                    record: rec,
                                  })
                                }
                                style={{ padding: "0.24rem 0.6rem", fontSize: "0.75rem" }}
                              >
                                <BookmarkIcon width={13} height={13} />
                                <span>{isSaved ? "Saved" : "Save"}</span>
                              </button>
                            </div>

                            <div className="record-fields-grid">
                              {Object.entries(rec).map(([field, val]) => {
                                const keyId = `${db.database}-${idx}-${field}`;
                                const isCopied = copiedKey === keyId;
                                const shownVal = maskPii ? maskSensitiveValue(field, val) : val;
                                const canPivot = isPivotableField(field, val);
                                const isPanVal = Boolean(val && onDecodePan && isLikelyPan(val));
                                const isIpVal = Boolean(val && IPV4_EXACT_RE.test(val.trim()));
                                const domainCandidate = val ? extractDomainCandidate(field, val) : null;
                                const emailWildcard =
                                  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim()) ? `${val.trim().split("@")[0]}@` : "";
                                return (
                                  <div key={field} className="field-pill">
                                    <div
                                      style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        gap: "0.25rem",
                                      }}
                                    >
                                      <span
                                        style={{
                                          fontSize: "0.7rem",
                                          fontWeight: 700,
                                          textTransform: "uppercase",
                                          letterSpacing: "0.05em",
                                          color: "var(--slate-subtle)",
                                        }}
                                      >
                                        {field}
                                      </span>
                                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.15rem" }}>
                                        <button
                                          type="button"
                                          className="entity-action-btn"
                                          aria-label={`Copy ${field}`}
                                          title="Copy"
                                          onClick={() => void handleCopy(keyId, val)}
                                        >
                                          {isCopied ? "✓" : <CopyIcon width={12} height={12} />}
                                        </button>
                                        {isPanVal && onDecodePan && (
                                          <button
                                            type="button"
                                            className="entity-action-btn"
                                            aria-label="Decode PAN offline"
                                            title={maskPii ? "Decode PAN offline ($0)" : `Decode PAN ${val.trim().toUpperCase()} ($0)`}
                                            onClick={() => onDecodePan(val.trim().toUpperCase())}
                                          >
                                            <DocumentIcon width={13} height={13} />
                                          </button>
                                        )}
                                        {onEnrichEntity && isIpVal && (
                                          <button
                                            type="button"
                                            className="entity-action-btn"
                                            title={`Enrich IP ${val}`}
                                            onClick={() => onEnrichEntity("ip", val.trim())}
                                          >
                                            <GlobeIcon width={12} height={12} />
                                          </button>
                                        )}
                                        {onEnrichEntity && domainCandidate && (
                                          <button
                                            type="button"
                                            className="entity-action-btn"
                                            title={`Enrich domain ${domainCandidate}`}
                                            onClick={() => onEnrichEntity("domain", domainCandidate)}
                                          >
                                            <GlobeIcon width={12} height={12} />
                                          </button>
                                        )}
                                        {emailWildcard && (
                                          <button
                                            type="button"
                                            className="entity-action-btn font-mono"
                                            title={`Search ${emailWildcard} across all domains`}
                                            onClick={() => onPivotSearch(emailWildcard)}
                                            style={{ fontSize: "0.68rem", fontWeight: 700 }}
                                          >
                                            @*
                                          </button>
                                        )}
                                        {canPivot && (
                                          <button
                                            type="button"
                                            className="entity-action-btn"
                                            aria-label={`Pivot search on ${val}`}
                                            title={maskPii ? "Pivot search" : `Pivot search: ${val}`}
                                            onClick={() => onPivotSearch(val)}
                                          >
                                            <PivotIcon width={13} height={13} />
                                          </button>
                                        )}
                                      </span>
                                    </div>
                                    <div
                                      className="font-mono"
                                      style={{ fontSize: "0.82rem", color: "var(--slate)", overflowWrap: "anywhere" }}
                                    >
                                      {shownVal}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {hasMoreRecords && (
                      <div style={{ display: "flex", gap: "0.5rem", justifyContent: "center", marginBlockStart: "0.9rem" }}>
                        <button
                          type="button"
                          className="paper-btn"
                          onClick={() =>
                            setDbVisibleCounts((prev) => ({
                              ...prev,
                              [db.database]: (prev[db.database] ?? 50) + 50,
                            }))
                          }
                        >
                          Show next 50 ({db.records.length - visibleLimit} left)
                        </button>
                        <button
                          type="button"
                          className="paper-btn"
                          onClick={() =>
                            setDbVisibleCounts((prev) => ({
                              ...prev,
                              [db.database]: db.records.length,
                            }))
                          }
                        >
                          Show all {db.records.length}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
});
