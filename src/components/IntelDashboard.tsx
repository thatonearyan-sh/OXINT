"use client";

import { memo, useMemo, useState } from "react";
import { resultsToCredsTxt } from "@/lib/export";
import {
  analyzeResultsIntelligence,
  maskSensitiveValue,
  type ExtractedEntity,
  type IntelligenceSummary,
} from "@/lib/intel";
import { isLikelyPan } from "@/lib/pan";
import { calculateQueryCostUsd } from "@/lib/query";
import type { SearchApiResponse } from "@/lib/types";
import { CopyIcon, DocumentIcon, DownloadIcon, GlobeIcon, PivotIcon, SearchIcon } from "./Icons";

export interface PivotHop {
  query: string;
  response: SearchApiResponse;
}

interface IntelDashboardProps {
  response: SearchApiResponse;
  precomputedIntel?: IntelligenceSummary | null;
  pivotTrail: PivotHop[];
  activeHopIdx: number;
  onSelectHop: (idx: number) => void;
  onPivotSearch: (value: string) => void;
  onExpandLinked?: (values: string[]) => void;
  onDecodePan?: (pan: string) => void;
  onEnrichEntity?: (kind: "ip" | "domain", value: string) => void;
  maskPii: boolean;
}

type EntityTab =
  | "names"
  | "emails"
  | "phones"
  | "usernames"
  | "socials"
  | "dobs"
  | "locations"
  | "sites"
  | "vehicles"
  | "documents"
  | "ips"
  | "passwords"
  | "hashes";

const IPV4_EXACT_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

function extractDomainCandidate(raw: string): string | null {
  const clean = raw.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0].split(":")[0];
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(clean) && !IPV4_EXACT_RE.test(clean)) {
    return clean;
  }
  return null;
}

function EntityLinkGraph({
  rootLabel,
  intel,
  databaseNames,
  maskPii,
  onSelectNode,
}: {
  rootLabel: string;
  intel: IntelligenceSummary;
  databaseNames: string[];
  maskPii: boolean;
  onSelectNode: (val: string, pivotable: boolean) => void;
}) {
  const nodes = useMemo(() => {
    const rawNodes: { label: string; raw: string; kind: string; pivotable: boolean }[] = [];
    const seen = new Set<string>();
    const pushUnique = (label: string, raw: string, kind: string, pivotable: boolean) => {
      const k = `${kind}:${raw.toLowerCase()}`;
      if (seen.has(k) || !raw) return;
      seen.add(k);
      rawNodes.push({ label, raw, kind, pivotable });
    };

    for (const db of databaseNames.slice(0, 4)) pushUnique(db, db, "DB", false);
    for (const e of intel.emails.slice(0, 3)) {
      pushUnique(maskPii ? maskSensitiveValue("Email", e.value) : e.value, e.value, "Email", true);
    }
    for (const p of intel.phones.slice(0, 2)) {
      pushUnique(maskPii ? maskSensitiveValue("Phone", p.value) : p.value, p.value, "Phone", true);
    }
    for (const u of intel.usernames.slice(0, 2)) pushUnique(u.value, u.value, "User", true);
    for (const ip of intel.ips.slice(0, 2)) pushUnique(ip.value, ip.value, "IP", true);

    return rawNodes.slice(0, 12);
  }, [intel, databaseNames, maskPii]);

  const width = 620;
  const height = 300;
  const cx = width / 2;
  const cy = height / 2;
  const rx = 215;
  const ry = 108;

  if (nodes.length === 0) {
    return (
      <p style={{ margin: "0.5rem 0", fontSize: "0.86rem", color: "var(--slate-muted)" }}>
        No linked nodes available for graph view.
      </p>
    );
  }

  return (
    <div className="node-graph-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", minWidth: "460px", height: "auto", display: "block" }}
        role="img"
        aria-label="Entity relationship graph"
      >
        {nodes.map((node, i) => {
          const angle = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
          const nx = cx + Math.cos(angle) * rx;
          const ny = cy + Math.sin(angle) * ry;
          const shortLabel = node.label.length > 20 ? `${node.label.slice(0, 18)}…` : node.label;
          return (
            <g key={`${node.kind}-${node.raw}-${i}`}>
              <line
                x1={cx}
                y1={cy}
                x2={nx}
                y2={ny}
                stroke={node.kind === "DB" ? "rgba(46, 68, 61, 0.35)" : "rgba(35, 52, 64, 0.25)"}
                strokeWidth={node.kind === "DB" ? 1.8 : 1.2}
                strokeDasharray={node.kind === "DB" ? undefined : "4 3"}
              />
              <g
                onClick={() => node.pivotable && onSelectNode(node.raw, node.pivotable)}
                style={{ cursor: node.pivotable ? "pointer" : "default" }}
              >
                <title>{`${node.kind}: ${node.label}${node.pivotable ? " (Click to pivot)" : ""}`}</title>
                <rect
                  x={nx - 66}
                  y={ny - 15}
                  width={132}
                  height={30}
                  rx={8}
                  fill={node.kind === "DB" ? "#2E443D" : "#FFFCF5"}
                  stroke={node.kind === "DB" ? "#2E443D" : "#233440"}
                  strokeOpacity={node.kind === "DB" ? 1 : 0.35}
                />
                <text
                  x={nx}
                  y={ny - 2}
                  textAnchor="middle"
                  fontSize={8}
                  fontWeight={700}
                  fill={node.kind === "DB" ? "#A9C9D5" : "#2E443D"}
                >
                  {node.kind}
                </text>
                <text
                  x={nx}
                  y={ny + 9}
                  textAnchor="middle"
                  fontSize={10}
                  fontFamily="monospace"
                  fill={node.kind === "DB" ? "#FFFCF5" : "#233440"}
                >
                  {shortLabel}
                </text>
              </g>
            </g>
          );
        })}

        <g>
          <rect x={cx - 72} y={cy - 18} width={144} height={36} rx={18} fill="#233440" />
          <text x={cx} y={cy + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#FFFCF5" fontFamily="monospace">
            {rootLabel.length > 20 ? `${rootLabel.slice(0, 18)}…` : rootLabel}
          </text>
        </g>
      </svg>
    </div>
  );
}

export const IntelDashboard = memo(function IntelDashboard({
  response,
  precomputedIntel,
  pivotTrail,
  activeHopIdx,
  onSelectHop,
  onPivotSearch,
  onExpandLinked,
  onDecodePan,
  onEnrichEntity,
  maskPii,
}: IntelDashboardProps) {
  const [activeEntityTab, setActiveEntityTab] = useState<EntityTab>("names");
  const [showAllChips, setShowAllChips] = useState(false);
  const [viewMode, setViewMode] = useState<"chips" | "graph">("chips");
  const [mergeAllHops, setMergeAllHops] = useState(false);
  const [copiedEntity, setCopiedEntity] = useState<string | null>(null);

  const effectiveResults = useMemo(() => {
    if (!mergeAllHops || pivotTrail.length <= 1) return response.results;
    return pivotTrail.flatMap((hop) => hop.response.results);
  }, [mergeAllHops, pivotTrail, response.results]);

  const intel = useMemo(() => {
    if (!mergeAllHops && precomputedIntel) return precomputedIntel;
    return analyzeResultsIntelligence(effectiveResults);
  }, [mergeAllHops, precomputedIntel, effectiveResults]);

  const databaseNames = useMemo(() => {
    const names = new Set<string>();
    for (const r of effectiveResults) {
      for (const db of r.databases) names.add(db.database);
    }
    return Array.from(names);
  }, [effectiveResults]);

  const entityTabs: { id: EntityTab; label: string; items: ExtractedEntity[]; pivotable: boolean; fieldName: string }[] = [
    { id: "names", label: "Names", items: intel.names, pivotable: true, fieldName: "Name" },
    { id: "emails", label: "Emails", items: intel.emails, pivotable: true, fieldName: "Email" },
    { id: "phones", label: "Phones", items: intel.phones, pivotable: true, fieldName: "Phone" },
    { id: "usernames", label: "Handles", items: intel.usernames, pivotable: true, fieldName: "Username" },
    { id: "socials", label: "Socials", items: intel.socials, pivotable: true, fieldName: "Social" },
    { id: "dobs", label: "DOBs", items: intel.dobs, pivotable: false, fieldName: "DOB" },
    { id: "locations", label: "Locations", items: intel.locations, pivotable: false, fieldName: "Location" },
    { id: "sites", label: "Sites", items: intel.sites, pivotable: true, fieldName: "Site" },
    { id: "vehicles", label: "Vehicles", items: intel.vehicles, pivotable: true, fieldName: "VIN" },
    { id: "documents", label: "IDs", items: intel.documents, pivotable: true, fieldName: "Document" },
    { id: "ips", label: "IPs", items: intel.ips, pivotable: true, fieldName: "IP" },
    { id: "passwords", label: "Passwords", items: intel.passwords, pivotable: true, fieldName: "Password" },
    { id: "hashes", label: "Hashes", items: intel.hashes, pivotable: false, fieldName: "Hash" },
  ];

  const nonEmptyTabs = entityTabs.filter((t) => t.items.length > 0);
  const visibleTabs = nonEmptyTabs.length > 0 ? nonEmptyTabs : entityTabs.slice(0, 4);

  const currentTabObj =
    visibleTabs.find((t) => t.id === activeEntityTab && t.items.length > 0) ||
    visibleTabs[0];

  const linkedExpandTargets = useMemo(() => {
    const queried = new Set(effectiveResults.map((r) => r.query.trim().toLowerCase()));
    const pool = [
      ...intel.emails.map((e) => e.value),
      ...intel.phones.map((e) => e.value),
      ...intel.usernames.map((e) => e.value),
    ];
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const v of pool) {
      const clean = v.trim();
      if (!clean || clean.length < 4) continue;
      const key = clean.toLowerCase();
      if (queried.has(key) || seen.has(key)) continue;
      seen.add(key);
      unique.push(clean);
      if (unique.length >= 8) break;
    }
    return unique;
  }, [intel.emails, intel.phones, intel.usernames, effectiveResults]);

  const reusedPasswordCount = useMemo(
    () => intel.passwords.filter((p) => p.count > 1).length,
    [intel.passwords]
  );

  const maxRecordsYear = Math.max(1, ...intel.timeline.map((t) => t.records));
  const totalCreds = intel.plaintextCount + intel.hashedCount;
  const plainPct = totalCreds > 0 ? Math.round((intel.plaintextCount / totalCreds) * 100) : 0;

  async function copyList(items: ExtractedEntity[]) {
    if (items.length === 0) return;
    try {
      await navigator.clipboard.writeText(items.map((i) => i.value).join("\n"));
      setCopiedEntity("all");
      setTimeout(() => setCopiedEntity(null), 1300);
    } catch {
      // ignore
    }
  }

  async function copyOne(val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedEntity(val);
      setTimeout(() => setCopiedEntity((p) => (p === val ? null : p)), 1200);
    } catch {
      // ignore
    }
  }

  function downloadCredsTxt() {
    const txt = resultsToCredsTxt(effectiveResults);
    if (!txt) return;
    const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `oxint-creds-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="paper-scope" style={{ marginBlockEnd: "1.25rem" }}>
      {/* Pivot Investigation Chain Breadcrumb */}
      {pivotTrail.length > 1 && (
        <div className="pivot-trail" aria-label="Investigation pivot chain">
          <span
            style={{
              fontSize: "0.76rem",
              fontWeight: 700,
              textTransform: "uppercase",
              color: "var(--pine)",
              letterSpacing: "0.06em",
            }}
          >
            Pivot Trail:
          </span>
          {pivotTrail.map((hop, idx) => (
            <div key={`${hop.query}-${idx}`} style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
              {idx > 0 && <span style={{ color: "var(--slate-subtle)" }}>→</span>}
              <button
                type="button"
                className="paper-tab-btn font-mono"
                aria-selected={!mergeAllHops && idx === activeHopIdx}
                onClick={() => {
                  setMergeAllHops(false);
                  onSelectHop(idx);
                }}
                style={{ padding: "0.25rem 0.6rem", fontSize: "0.78rem" }}
              >
                {hop.query}
              </button>
            </div>
          ))}
          <button
            type="button"
            className="paper-btn"
            aria-pressed={mergeAllHops}
            onClick={() => setMergeAllHops((p) => !p)}
            style={{ marginInlineStart: "auto", padding: "0.24rem 0.65rem", fontSize: "0.75rem" }}
          >
            Merge All Hops ({pivotTrail.length})
          </button>
        </div>
      )}

      {/* Visual Intelligence Bento */}
      <div className="intel-bento">
        <div className="ivory-card" style={{ padding: "1.2rem 1.35rem" }}>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.5rem",
              marginBlockEnd: "0.85rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
              <h3 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 500 }}>
                Profile &amp; Entities
              </h3>
              <div className="paper-tab-bar" role="tablist" aria-label="Entity display mode" style={{ paddingBottom: 0 }}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "chips"}
                  className="paper-tab-btn"
                  style={{ padding: "0.22rem 0.6rem", fontSize: "0.74rem" }}
                  onClick={() => setViewMode("chips")}
                >
                  Entities
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "graph"}
                  className="paper-tab-btn"
                  style={{ padding: "0.22rem 0.6rem", fontSize: "0.74rem" }}
                  onClick={() => setViewMode("graph")}
                >
                  Link Graph
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
              {onExpandLinked && linkedExpandTargets.length > 0 && (
                <button
                  type="button"
                  className="pine-submit-btn"
                  style={{ padding: "0.28rem 0.7rem", fontSize: "0.76rem" }}
                  title={`Batch pivot ${linkedExpandTargets.join(", ")}`}
                  onClick={() => onExpandLinked(linkedExpandTargets)}
                >
                  <SearchIcon width={13} height={13} />
                  <span>
                    Expand {linkedExpandTargets.length} (~$
                    {(linkedExpandTargets.length * calculateQueryCostUsd(100, 1)).toFixed(3)})
                  </span>
                </button>
              )}
              {viewMode === "chips" && currentTabObj.items.length > 0 && (
                <button
                  type="button"
                  className="paper-btn"
                  style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}
                  onClick={() => void copyList(currentTabObj.items)}
                >
                  <CopyIcon width={13} height={13} />
                  <span>{copiedEntity === "all" ? "Copied ✓" : `Copy ${currentTabObj.items.length}`}</span>
                </button>
              )}
            </div>
          </div>

          {viewMode === "graph" ? (
            <EntityLinkGraph
              rootLabel={effectiveResults[0]?.query || "Target"}
              intel={intel}
              databaseNames={databaseNames}
              maskPii={maskPii}
              onSelectNode={(val, pivotable) => {
                if (pivotable) onPivotSearch(val);
              }}
            />
          ) : (
            <>
              <div className="paper-tab-bar" role="tablist" aria-label="Entity categories" style={{ marginBlockEnd: "0.85rem" }}>
                {visibleTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={currentTabObj.id === tab.id}
                    className="paper-tab-btn"
                    onClick={() => setActiveEntityTab(tab.id)}
                    style={{ padding: "0.32rem 0.7rem", fontSize: "0.78rem" }}
                  >
                    <span>{tab.label}</span>
                    <span className="tabular-nums" style={{ opacity: 0.75 }}>
                      ({tab.items.length})
                    </span>
                  </button>
                ))}
              </div>

              {currentTabObj.items.length === 0 ? (
                <p style={{ margin: "0.5rem 0", fontSize: "0.86rem", color: "var(--slate-muted)" }}>
                  No extracted entities.
                </p>
              ) : (
                <div style={{ display: "grid", gap: "0.65rem" }}>
                  <div className="entity-chip-wrap">
                    {(showAllChips ? currentTabObj.items : currentTabObj.items.slice(0, 24)).map((ent) => {
                      const shown = maskPii ? maskSensitiveValue(currentTabObj.fieldName, ent.value) : ent.value;
                      const emailLocal =
                        currentTabObj.id === "emails" && ent.value.includes("@") ? ent.value.split("@")[0] : "";
                      const panCandidate = onDecodePan && isLikelyPan(ent.value);
                      const isIp = currentTabObj.id === "ips" && IPV4_EXACT_RE.test(ent.value.trim());
                      const domainCandidate =
                        currentTabObj.id === "sites" ? extractDomainCandidate(ent.value) : null;
                      return (
                        <div key={ent.value} className="entity-chip">
                          <span title={`Seen in ${ent.databases.join(", ")}`}>{shown}</span>
                          {ent.count > 1 && (
                            <span style={{ fontSize: "0.68rem", color: "var(--pine)", fontWeight: 700 }}>
                              {currentTabObj.id === "passwords" ? `Reuse ×${ent.count}` : `×${ent.count}`}
                            </span>
                          )}
                          <button
                            type="button"
                            className="entity-action-btn"
                            aria-label={`Copy ${currentTabObj.fieldName}`}
                            title="Copy"
                            onClick={() => void copyOne(ent.value)}
                          >
                            {copiedEntity === ent.value ? "✓" : <CopyIcon width={12} height={12} />}
                          </button>
                          {emailLocal && (
                            <button
                              type="button"
                              className="entity-action-btn font-mono"
                              title={`Search ${emailLocal}@ across all domains`}
                              onClick={() => onPivotSearch(`${emailLocal}@`)}
                              style={{ fontSize: "0.68rem", fontWeight: 700 }}
                            >
                              @*
                            </button>
                          )}
                          {panCandidate && (
                            <button
                              type="button"
                              className="entity-action-btn"
                              title="Decode PAN"
                              onClick={() => onDecodePan(ent.value.trim().toUpperCase())}
                            >
                              <DocumentIcon width={12} height={12} />
                            </button>
                          )}
                          {onEnrichEntity && isIp && (
                            <button
                              type="button"
                              className="entity-action-btn"
                              title={`Enrich IP ${ent.value}`}
                              onClick={() => onEnrichEntity("ip", ent.value.trim())}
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
                          {currentTabObj.pivotable && (
                            <button
                              type="button"
                              className="entity-action-btn"
                              aria-label={`Pivot search on ${ent.value}`}
                              title="Pivot search"
                              onClick={() => onPivotSearch(ent.value)}
                            >
                              <PivotIcon width={13} height={13} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {currentTabObj.items.length > 24 && (
                    <div>
                      <button
                        type="button"
                        className="paper-btn"
                        style={{ padding: "0.25rem 0.65rem", fontSize: "0.75rem" }}
                        onClick={() => setShowAllChips((p) => !p)}
                      >
                        {showAllChips ? "Show fewer" : `Show all ${currentTabObj.items.length}`}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Breach Timeline & Password Hygiene */}
        <div
          className="ivory-card"
          style={{
            padding: "1.2rem 1.35rem",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: "0.9rem",
          }}
        >
          <div>
            <h3 style={{ margin: "0 0 0.75rem", fontSize: "1.2rem", fontWeight: 500 }}>
              Timeline
            </h3>

            {intel.timeline.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--slate-muted)" }}>No timeline data.</p>
            ) : (
              <div style={{ display: "grid", gap: "0.42rem" }}>
                {intel.timeline.slice(-6).map((pt) => {
                  const pct = Math.max(8, Math.round((pt.records / maxRecordsYear) * 100));
                  return (
                    <div
                      key={pt.year}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "56px 1fr 48px",
                        alignItems: "center",
                        gap: "0.5rem",
                        fontSize: "0.78rem",
                      }}
                    >
                      <span className="font-mono" style={{ fontWeight: 600 }}>
                        {pt.year}
                      </span>
                      <div
                        style={{
                          blockSize: "10px",
                          borderRadius: "999px",
                          backgroundColor: "var(--paper)",
                          border: "1px solid var(--border-paper)",
                          overflow: "clip",
                        }}
                      >
                        <div
                          style={{
                            inlineSize: `${pct}%`,
                            blockSize: "100%",
                            backgroundColor: "var(--pine)",
                            borderRadius: "999px",
                          }}
                        />
                      </div>
                      <span className="font-mono tabular-nums" style={{ textAlign: "right", color: "var(--slate-muted)" }}>
                        {pt.records}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {totalCreds > 0 && (
            <div style={{ paddingBlockStart: "0.65rem", borderBlockStart: "1px solid var(--border-paper)", display: "grid", gap: "0.5rem" }}>
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "0.76rem",
                    fontWeight: 600,
                    marginBlockEnd: "0.35rem",
                  }}
                >
                  <span>Plaintext: {intel.plaintextCount} ({plainPct}%)</span>
                  <span style={{ color: "var(--slate-muted)" }}>Hashed: {intel.hashedCount}</span>
                </div>
                <div style={{ display: "flex", blockSize: "8px", borderRadius: "999px", overflow: "clip", backgroundColor: "var(--mist)" }}>
                  <div style={{ inlineSize: `${plainPct}%`, backgroundColor: "var(--slate)" }} />
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.74rem", color: reusedPasswordCount > 0 ? "var(--pine)" : "var(--slate-muted)", fontWeight: 600 }}>
                  {reusedPasswordCount > 0
                    ? `${reusedPasswordCount} reused password${reusedPasswordCount === 1 ? "" : "s"}`
                    : "No password reuse"}
                </span>
                {intel.credentialPairs.length > 0 && (
                  <button
                    type="button"
                    className="paper-btn"
                    style={{ padding: "0.22rem 0.55rem", fontSize: "0.72rem" }}
                    onClick={downloadCredsTxt}
                  >
                    <DownloadIcon width={12} height={12} />
                    <span>creds.txt</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
});
