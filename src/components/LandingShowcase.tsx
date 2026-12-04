"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { analyzePan } from "@/lib/pan";
import { API_UNLIMITED_PLANS, PACKAGE_PLANS, TIME_PASS_PLANS } from "@/lib/offers";
import { MAIN_FAQS, SEO_TOOL_PAGES } from "@/lib/seo";
import { SmoothFaqAccordion } from "./SmoothFaqAccordion";
import { DocumentIcon, GlobeIcon, LayersIcon, SearchIcon } from "./Icons";

interface LandingShowcaseProps {
  freeDailyLimit?: number;
  onStartFreeSignup: () => void;
  onFocusSignIn: () => void;
}

const SAMPLE_PROFILES = [
  {
    id: "identity",
    tabLabel: "Email & Alias Pivot",
    query: "a.mercer@example.com",
    latencyMs: 184,
    costUsd: "$0.0133",
    databases: [
      { name: "SaaS Leak Registry 2023", hits: 2, fields: "Email · Full Name · Phone · Region" },
      { name: "Dev Forum Snapshot", hits: 1, fields: "Username (@amercer_dev) · Join IP · Email" },
      { name: "FinTech Support Archive", hits: 1, fields: "Masked PAN · Mobile · City (Bengaluru)" },
    ],
    nodes: [
      { kind: "EMAIL", label: "a.mercer@ex•••.com", tone: "slate" },
      { kind: "PHONE", label: "+91 ••••••8210", tone: "pine" },
      { kind: "HANDLE", label: "@amercer_dev", tone: "pine" },
      { kind: "IP", label: "103.21.•••.44", tone: "slate" },
      { kind: "CITY", label: "Bengaluru, IN", tone: "slate" },
      { kind: "PASSWORD", label: "2 Plain · 1 Bcrypt", tone: "warn" },
    ],
    hygieneLabel: "High Reuse Exposure (2 cleartext hashes detected)",
  },
  {
    id: "pan",
    tabLabel: "Tax & Bank Cross-Check",
    query: "ABCPD1234E",
    latencyMs: 42,
    costUsd: "$0.0000 (Offline)",
    databases: [
      { name: "CBDT Format Structure", hits: 1, fields: "Pos 4 = P (Individual) · Valid 10-char PAN" },
      { name: "Linked IFSC Registry", hits: 1, fields: "HDFC0001284 · NEFT/RTGS/UPI Active" },
      { name: "Postal Delivery Circle", hits: 1, fields: "560001 · Bengaluru GPO Division" },
    ],
    nodes: [
      { kind: "HOLDER", label: "P — Individual", tone: "pine" },
      { kind: "SERIES", label: "ABCPD · Surname D", tone: "slate" },
      { kind: "BANK", label: "HDFC · Koramangala", tone: "pine" },
      { kind: "PIN", label: "560001 (Delivery)", tone: "slate" },
      { kind: "AUTH", label: "Syntax Verified ✓", tone: "pine" },
      { kind: "COST", label: "$0 Quota Used", tone: "pine" },
    ],
    hygieneLabel: "Zero upstream quota billed for built-in registry tools",
  },
  {
    id: "api",
    tabLabel: "Infra & Network Trace",
    query: "104.21.48.200",
    latencyMs: 112,
    costUsd: "$0.0050",
    databases: [
      { name: "IP & ASN Directory", hits: 1, fields: "AS13335 · Network Edge · Anycast Geo" },
      { name: "RDAP & DNS Sweep", hits: 4, fields: "NS · MX · SPF · DMARC Active" },
      { name: "Historic Host Exposure", hits: 2, fields: "Port Service Logs · Linked Subdomains" },
    ],
    nodes: [
      { kind: "ASN", label: "AS13335 Edge Net", tone: "slate" },
      { kind: "DNS", label: "SPF + DMARC Strict", tone: "pine" },
      { kind: "RDAP", label: "Active Registrar Lock", tone: "pine" },
      { kind: "RATE", label: "3/s · 4,500/24h", tone: "slate" },
      { kind: "FORMAT", label: "CSV · JSON · MD", tone: "pine" },
      { kind: "KEY", label: "ox_live_••••••••", tone: "slate" },
    ],
    hygieneLabel: "Full JSON + one-click export via REST API or Web Console",
  },
] as const;

const API_SNIPPETS: Record<"curl" | "python" | "node", string> = {
  curl: `curl -X POST https://oxint.vercel.app/api/v1/search \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ox_live_your_scoped_key" \\
  -d '{"query":"example@gmail.com","limit":100,"mode":"smart"}'`,
  python: `import requests

res = requests.post(
    "https://oxint.vercel.app/api/v1/search",
    headers={"x-api-key": "ox_live_your_scoped_key"},
    json={"query": "example@gmail.com", "limit": 100, "mode": "smart"},
)
print(res.json()["billing"], res.headers["x-ratelimit-remaining-second"])`,
  node: `const res = await fetch("https://oxint.vercel.app/api/v1/search", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": "ox_live_your_scoped_key",
  },
  body: JSON.stringify({ query: "example@gmail.com", limit: 100 }),
});
const data = await res.json();`,
};

const API_SAMPLE_JSON = `{
  "ok": true,
  "requestId": "req_a1b2c3d4e5f6",
  "count": 1,
  "results": [{ "query": "sample@example.org", "totalResults": 0, "databases": [] }],
  "totalCostUsd": 0.013333,
  "billing": { "keyType": "metered", "chargedUsd": 0.013333, "remainingBalanceUsd": 17.986667 },
  "rateLimit": { "remainingSecond": 2, "remainingMinute": 119, "remainingHour": 599, "remainingDay": 4499 }
}`;

export function LandingShowcase({
  freeDailyLimit = 5,
  onStartFreeSignup,
  onFocusSignIn,
}: LandingShowcaseProps) {
  const [sampleIdx, setSampleIdx] = useState(0);
  const [selectedNodeIdx, setSelectedNodeIdx] = useState(0);
  const [demoMode, setDemoMode] = useState<"graph" | "pan" | "api">("graph");
  const [panInput, setPanInput] = useState("ABCPD1234E");
  const [apiLang, setApiLang] = useState<"curl" | "python" | "node">("curl");

  const activeSample = SAMPLE_PROFILES[sampleIdx] ?? SAMPLE_PROFILES[0];
  const panOutcome = useMemo(() => analyzePan(panInput), [panInput]);
  const landingFaqs = useMemo(() => MAIN_FAQS.slice(0, 6), []);

  return (
    <div style={{ display: "grid" }}>
      {/* Editorial Architecture Band */}
      <section className="paper-scope" style={{ padding: "2.8rem max(1rem, 3%) 2.2rem" }}>
        <div style={{ maxInlineSize: "1260px", marginInline: "auto", display: "grid", gap: "2rem" }}>
          <div className="landing-feature-split ivory-card" style={{ padding: "clamp(1.25rem, 3vw, 2rem)", overflow: "hidden" }}>
            <div style={{ display: "grid", gap: "0.9rem", alignContent: "center", minWidth: 0 }}>
              <span className="font-mono" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--pine)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
                Built for Investigators &amp; Automation Teams
              </span>
              <h2 style={{ margin: 0, fontSize: "clamp(1.5rem, 3vw, 2.2rem)", fontWeight: 500, lineHeight: 1.16 }}>
                Correlation graphs, registry checkers &amp; metered REST APIs under one roof.
              </h2>
              <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.6 }}>
                Stop stitching together broken Telegram bots and fragmented lookup scripts. Query breached indexes with Smart Mode cost protection, inspect Indian financial &amp; postal identifiers instantly, pivot across linked IPs/domains, and issue scoped API keys with per-second rate enforcement.
              </p>
              <div className="landing-mini-stats">
                <div className="landing-stat-box">
                  <strong className="font-serif tabular-nums">$10 = ~750</strong>
                  <span>Standard 100-row queries</span>
                </div>
                <div className="landing-stat-box">
                  <strong className="font-serif tabular-nums">Up to 25×</strong>
                  <span>Queued batch lookups</span>
                </div>
                <div className="landing-stat-box">
                  <strong className="font-serif tabular-nums">12+ Modules</strong>
                  <span>Scoped access per key</span>
                </div>
              </div>
            </div>

            <div
              style={{
                borderRadius: "0.85rem",
                overflow: "hidden",
                border: "1px solid rgba(35, 52, 64, 0.22)",
                backgroundColor: "#1b2832",
              }}
            >
              <img
                src="/assets/showcase/hero-intelligence-console.jpg"
                alt="OXINT workspace correlation rings and dossier card layout"
                style={{ width: "100%", height: "auto", display: "block", objectFit: "cover" }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Interactive No-Signup Live Demo Sandbox */}
      <section id="landing-demo" className="slate-scope" style={{ backgroundColor: "var(--slate)", color: "var(--ivory)", padding: "3rem max(1rem, 3%)" }}>
        <div style={{ maxInlineSize: "1260px", marginInline: "auto", display: "grid", gap: "1.4rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "1rem" }}>
            <div style={{ maxInlineSize: "62ch", display: "grid", gap: "0.35rem" }}>
              <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--mist)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Interactive Live Preview · No Login Required
              </span>
              <h2 style={{ margin: 0, fontSize: "clamp(1.55rem, 3.2vw, 2.25rem)", fontWeight: 500, color: "var(--ivory)" }}>
                Test the console mechanics right here
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Interactive showcase mode"
              style={{
                display: "inline-flex",
                flexWrap: "wrap",
                gap: "0.3rem",
                padding: "0.25rem",
                borderRadius: "0.65rem",
                backgroundColor: "rgba(255, 252, 245, 0.06)",
                border: "1px solid var(--border-slate)",
              }}
            >
              {[
                { id: "graph" as const, label: "Correlation Graph", icon: <SearchIcon width={14} height={14} /> },
                { id: "pan" as const, label: "Live PAN Decoder", icon: <DocumentIcon width={14} height={14} /> },
                { id: "api" as const, label: "REST API v1", icon: <GlobeIcon width={14} height={14} /> },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={demoMode === t.id}
                  className="slate-btn"
                  onClick={() => setDemoMode(t.id)}
                  style={{
                    backgroundColor: demoMode === t.id ? "var(--mist)" : "transparent",
                    color: demoMode === t.id ? "var(--slate)" : "var(--ivory)",
                    borderColor: demoMode === t.id ? "var(--mist)" : "transparent",
                    fontWeight: demoMode === t.id ? 700 : 500,
                  }}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          {demoMode === "graph" && (
            <div
              style={{
                borderRadius: "1rem",
                border: "1px solid var(--border-slate)",
                backgroundColor: "rgba(255, 252, 245, 0.04)",
                padding: "clamp(1rem, 3vw, 1.5rem)",
                display: "grid",
                gap: "1.1rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  {SAMPLE_PROFILES.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      className="slate-btn"
                      aria-pressed={sampleIdx === idx}
                      onClick={() => {
                        setSampleIdx(idx);
                        setSelectedNodeIdx(0);
                      }}
                    >
                      <span>{s.tabLabel}</span>
                    </button>
                  ))}
                </div>
                <span className="font-mono" style={{ fontSize: "0.75rem", color: "var(--mist)" }}>
                  Query: <strong>{activeSample.query}</strong> · {activeSample.latencyMs}ms · {activeSample.costUsd}
                </span>
              </div>

              <div className="landing-demo-grid">
                <div style={{ display: "grid", gap: "0.65rem", minWidth: 0 }}>
                  <div style={{ fontSize: "0.78rem", color: "var(--mist)", fontWeight: 700 }}>
                    CLICKABLE PIVOT ENTITIES (SIMULATED ARCHIVE SNAPSHOT)
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 155px), 1fr))", gap: "0.55rem" }}>
                    {activeSample.nodes.map((node, nIdx) => {
                      const active = selectedNodeIdx === nIdx;
                      return (
                        <button
                          key={node.kind + node.label}
                          type="button"
                          onClick={() => setSelectedNodeIdx(nIdx)}
                          style={{
                            textAlign: "left",
                            padding: "0.65rem 0.78rem",
                            borderRadius: "0.65rem",
                            border: active ? "1.5px solid var(--mist)" : "1px solid rgba(169, 201, 213, 0.24)",
                            backgroundColor: active ? "rgba(169, 201, 213, 0.16)" : "rgba(26, 40, 50, 0.75)",
                            color: "var(--ivory)",
                            cursor: "pointer",
                            display: "grid",
                            gap: "0.18rem",
                          }}
                        >
                          <span className="font-mono" style={{ fontSize: "0.64rem", color: "var(--mist)" }}>
                            {node.kind}
                          </span>
                          <strong className="font-mono" style={{ fontSize: "0.78rem", overflowWrap: "anywhere" }}>
                            {node.label}
                          </strong>
                        </button>
                      );
                    })}
                  </div>
                  <div
                    className="font-mono"
                    style={{
                      fontSize: "0.74rem",
                      color: "rgba(255, 252, 245, 0.78)",
                      padding: "0.55rem 0.75rem",
                      borderRadius: "0.5rem",
                      backgroundColor: "rgba(46, 68, 61, 0.35)",
                      border: "1px solid rgba(169, 201, 213, 0.2)",
                    }}
                  >
                    {activeSample.hygieneLabel}
                  </div>
                </div>

                <div style={{ display: "grid", gap: "0.6rem", alignContent: "start", minWidth: 0 }}>
                  <div style={{ fontSize: "0.78rem", color: "var(--mist)", fontWeight: 700 }}>
                    MATCHED INDEX BLOCKS
                  </div>
                  {activeSample.databases.map((db) => (
                    <div
                      key={db.name}
                      style={{
                        padding: "0.72rem 0.85rem",
                        borderRadius: "0.6rem",
                        border: "1px solid rgba(255, 252, 245, 0.14)",
                        backgroundColor: "rgba(255, 252, 245, 0.05)",
                        display: "grid",
                        gap: "0.2rem",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                        <strong style={{ fontSize: "0.86rem" }}>{db.name}</strong>
                        <span className="font-mono" style={{ fontSize: "0.68rem", color: "var(--mist)" }}>
                          {db.hits} {db.hits === 1 ? "match" : "matches"}
                        </span>
                      </div>
                      <span className="font-mono" style={{ fontSize: "0.72rem", color: "rgba(255,252,245,0.72)" }}>
                        {db.fields}
                      </span>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="pine-submit-btn"
                    onClick={onStartFreeSignup}
                    style={{ marginBlockStart: "0.25rem", justifySelf: "start" }}
                  >
                    Run Real Queries Free ({freeDailyLimit}/day) →
                  </button>
                </div>
              </div>
            </div>
          )}

          {demoMode === "pan" && (
            <div
              className="paper-scope ivory-card"
              style={{ padding: "clamp(1rem, 3vw, 1.5rem)", display: "grid", gap: "1rem", color: "var(--slate)" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
                <div>
                  <strong style={{ fontSize: "1.02rem" }}>Live Offline PAN Structural Analyzer</strong>
                  <span style={{ display: "block", fontSize: "0.8rem", color: "var(--slate-muted)" }}>
                    Runs right inside your browser (`$0` cost). Try typing or picking a sample:
                  </span>
                </div>
                <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                  {[
                    { label: "Individual (P)", code: "ABCPD1234E" },
                    { label: "Company (C)", code: "AABCU9603R" },
                    { label: "Trust (T)", code: "AAACT2727Q" },
                  ].map((ex) => (
                    <button
                      key={ex.code}
                      type="button"
                      className="paper-btn"
                      style={{ fontSize: "0.72rem", padding: "0.28rem 0.58rem" }}
                      onClick={() => setPanInput(ex.code)}
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="text"
                maxLength={10}
                className="ivory-input font-mono"
                value={panInput}
                onChange={(e) => setPanInput(e.target.value.toUpperCase())}
                placeholder="Enter 10-character PAN (e.g. ABCPD1234E)"
                style={{ fontSize: "1.05rem", letterSpacing: "0.1em", fontWeight: 700 }}
              />

              {panOutcome.ok && panOutcome.analysis ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: "0.65rem" }}>
                  {[
                    { pos: "Pos 1–3", seg: panOutcome.analysis.alphaSeries, note: "Alpha series" },
                    { pos: "Pos 4", seg: panOutcome.analysis.holderTypeCode, note: panOutcome.analysis.holderTypeShort },
                    { pos: "Pos 5", seg: panOutcome.analysis.nameChar, note: panOutcome.analysis.holderTypeCode === "P" ? "Surname initial" : "Entity initial" },
                    { pos: "Pos 6–9", seg: panOutcome.analysis.numericPart, note: "Sequence digits" },
                    { pos: "Pos 10", seg: panOutcome.analysis.checkDigit, note: "Check letter" },
                  ].map((s) => (
                    <div
                      key={s.pos}
                      style={{
                        padding: "0.72rem 0.85rem",
                        borderRadius: "0.6rem",
                        backgroundColor: s.pos === "Pos 4" ? "rgba(46, 68, 61, 0.1)" : "var(--paper)",
                        border: s.pos === "Pos 4" ? "1.5px solid var(--pine)" : "1px solid var(--border-paper)",
                      }}
                    >
                      <span className="font-mono" style={{ fontSize: "0.64rem", color: "var(--pine)", fontWeight: 700 }}>
                        {s.pos}
                      </span>
                      <div className="font-mono" style={{ fontSize: "1.3rem", fontWeight: 700, letterSpacing: "0.08em" }}>
                        {s.seg}
                      </div>
                      <span style={{ fontSize: "0.75rem", color: "var(--slate-muted)" }}>{s.note}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: "0.84rem", fontWeight: 600 }}>
                  {panOutcome.error}
                </p>
              )}

              <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
                <Link href="/tools/pan-decoder" className="pine-submit-btn" style={{ textDecoration: "none", fontSize: "0.82rem" }}>
                  Open Full 6-Tool Suite →
                </Link>
              </div>
            </div>
          )}

          {demoMode === "api" && (
            <div className="landing-feature-split" style={{ gap: "1.25rem", alignItems: "stretch" }}>
              <div
                style={{
                  borderRadius: "0.85rem",
                  border: "1px solid var(--border-slate)",
                  backgroundColor: "#17232c",
                  padding: "1.1rem",
                  display: "grid",
                  gap: "0.85rem",
                  minWidth: 0,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.4rem" }}>
                  <div style={{ display: "flex", gap: "0.35rem" }}>
                    {(["curl", "python", "node"] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        className="slate-btn"
                        aria-pressed={apiLang === l}
                        onClick={() => setApiLang(l)}
                        style={{ padding: "0.26rem 0.62rem", fontSize: "0.74rem", textTransform: "uppercase" }}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono" style={{ fontSize: "0.7rem", color: "var(--mist)" }}>
                    3/s · 120/m · 600/h · 4,500/24h
                  </span>
                </div>

                <pre
                  className="font-mono"
                  style={{
                    margin: 0,
                    padding: "0.85rem",
                    borderRadius: "0.55rem",
                    backgroundColor: "rgba(255,252,245,0.05)",
                    color: "var(--ivory)",
                    fontSize: "0.75rem",
                    lineHeight: 1.5,
                    overflowX: "auto",
                  }}
                >
                  <code>{API_SNIPPETS[apiLang]}</code>
                </pre>

                <pre
                  className="font-mono"
                  style={{
                    margin: 0,
                    padding: "0.85rem",
                    borderRadius: "0.55rem",
                    backgroundColor: "rgba(46, 68, 61, 0.22)",
                    border: "1px solid rgba(169, 201, 213, 0.24)",
                    color: "var(--mist)",
                    fontSize: "0.72rem",
                    lineHeight: 1.45,
                    overflowX: "auto",
                  }}
                >
                  <code>{API_SAMPLE_JSON}</code>
                </pre>
              </div>

              <div
                style={{
                  borderRadius: "0.85rem",
                  overflow: "hidden",
                  border: "1px solid var(--border-slate)",
                  backgroundColor: "#17232c",
                  display: "grid",
                  alignContent: "space-between",
                }}
              >
                <img
                  src="/assets/showcase/api-network-topology.jpg"
                  alt="OXINT distributed REST API v1 routing topology"
                  style={{ width: "100%", height: "auto", display: "block", objectFit: "cover" }}
                />
                <div style={{ padding: "1rem 1.15rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
                  <div>
                    <strong style={{ display: "block", fontSize: "0.94rem" }}>Scoped Keys (`ox_live_...`)</strong>
                    <span style={{ fontSize: "0.78rem", color: "rgba(255,252,245,0.72)" }}>
                      Metered ($1 creation fee) or Unlimited ($40–$199).
                    </span>
                  </div>
                  <Link href="/api-docs" className="slate-btn" style={{ textDecoration: "none", borderColor: "var(--mist)", color: "var(--mist)" }}>
                    Read API Docs →
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 6 Verification Tools Grid */}
      <section className="paper-scope" style={{ padding: "3rem max(1rem, 3%) 2.2rem" }}>
        <div style={{ maxInlineSize: "1260px", marginInline: "auto", display: "grid", gap: "1.35rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "0.75rem" }}>
            <div>
              <span className="font-mono" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--pine)", textTransform: "uppercase" }}>
                Built-In Utility Suite · Free Forever Quotas
              </span>
              <h2 style={{ margin: "0.2rem 0 0", fontSize: "clamp(1.5rem, 3vw, 2.05rem)", fontWeight: 500 }}>
                6 Verification Tools Included in Every Account
              </h2>
            </div>
            <Link href="/tools" prefetch={false} className="paper-btn" style={{ textDecoration: "none" }}>
              Open Tools Hub →
            </Link>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 290px), 1fr))", gap: "0.95rem" }}>
            {SEO_TOOL_PAGES.map((tool) => (
              <Link
                key={tool.slug}
                href={`/tools/${tool.slug}`}
                className="ivory-card tool-selector-card"
                style={{ padding: "1.15rem 1.25rem", textDecoration: "none", color: "inherit", display: "grid", gap: "0.45rem" }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.35rem" }}>
                  <strong style={{ fontSize: "0.98rem", color: "var(--slate)" }}>{tool.h1}</strong>
                  <span className="font-mono" style={{ fontSize: "0.64rem", fontWeight: 700, padding: "0.1rem 0.44rem", borderRadius: "999px", backgroundColor: "rgba(46, 68, 61, 0.12)", color: "var(--pine)" }}>
                    {tool.badge}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--slate-muted)", lineHeight: 1.5 }}>
                  {tool.subtitle}
                </p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing & Payment Rails Snapshot */}
      <section className="paper-scope" style={{ padding: "1rem max(1rem, 3%) 3rem" }}>
        <div style={{ maxInlineSize: "1260px", marginInline: "auto", display: "grid", gap: "1.35rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "0.75rem" }}>
            <div>
              <span className="font-mono" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--pine)", textTransform: "uppercase" }}>
                Crypto (OxaPay) · INR UPI Vouchers · Zero Subscriptions Required
              </span>
              <h2 style={{ margin: "0.2rem 0 0", fontSize: "clamp(1.5rem, 3vw, 2.05rem)", fontWeight: 500 }}>
                Pick a Pack, Time Pass, or Dedicated API Quota
              </h2>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <Link href="/pricing" className="paper-btn" style={{ textDecoration: "none" }}>
                Full Comparison
              </Link>
              <Link href="/checkout?kind=voucher" prefetch={false} className="pine-submit-btn" style={{ textDecoration: "none" }}>
                Pay INR / Redeem Voucher →
              </Link>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 245px), 1fr))", gap: "0.95rem" }}>
            <div className="ivory-card" style={{ padding: "1.2rem", display: "grid", gap: "0.55rem", alignContent: "space-between" }}>
              <div>
                <span className="font-mono" style={{ fontSize: "0.68rem", color: "var(--pine)", fontWeight: 700 }}>FREE EXPLORER</span>
                <div className="font-serif" style={{ fontSize: "1.85rem", fontWeight: 500 }}>$0</div>
                <p style={{ margin: "0.2rem 0 0", fontSize: "0.8rem", color: "var(--slate-muted)" }}>
                  {freeDailyLimit} free queries daily + all offline/free utilities. Instant verification signup.
                </p>
              </div>
              <button type="button" className="paper-btn" onClick={onStartFreeSignup}>
                Create Free Account
              </button>
            </div>

            {PACKAGE_PLANS.slice(0, 2).map((pkg) => (
              <div
                key={pkg.id}
                className={pkg.popular ? "slate-scope" : "ivory-card"}
                style={{
                  padding: "1.2rem",
                  display: "grid",
                  gap: "0.55rem",
                  alignContent: "space-between",
                  borderRadius: "1rem",
                  ...(pkg.popular ? { backgroundColor: "var(--slate)", color: "var(--ivory)", border: "2px solid var(--mist)" } : {}),
                }}
              >
                <div>
                  <span className="font-mono" style={{ fontSize: "0.68rem", color: pkg.popular ? "var(--mist)" : "var(--pine)", fontWeight: 700 }}>
                    {pkg.popular ? "POPULAR PACK" : "CREDIT PACK"}
                  </span>
                  <div className="font-serif" style={{ fontSize: "1.85rem", fontWeight: 500 }}>
                    ${pkg.priceUsd} <span style={{ fontSize: "0.85rem", opacity: 0.78 }}>/ {pkg.name}</span>
                  </div>
                  <p style={{ margin: "0.2rem 0 0", fontSize: "0.8rem", opacity: 0.82 }}>
                    ${pkg.includedCreditsUsd} wallet + {pkg.dailyFreeLimit}/day · {pkg.maxSessions} devices.
                  </p>
                </div>
                <Link
                  href={`/checkout?kind=package&plan=${pkg.id}`}
                  className={pkg.popular ? "slate-btn" : "pine-submit-btn"}
                  style={{
                    textDecoration: "none",
                    textAlign: "center",
                    ...(pkg.popular ? { backgroundColor: "var(--mist)", color: "var(--slate)", borderColor: "var(--mist)", fontWeight: 700 } : {}),
                  }}
                >
                  Get {pkg.name} →
                </Link>
              </div>
            ))}

            <div className="ivory-card" style={{ padding: "1.2rem", display: "grid", gap: "0.55rem", alignContent: "space-between" }}>
              <div>
                <span className="font-mono" style={{ fontSize: "0.68rem", color: "var(--pine)", fontWeight: 700 }}>PASSES &amp; UNLIMITED API</span>
                <div className="font-serif" style={{ fontSize: "1.85rem", fontWeight: 500 }}>
                  ${TIME_PASS_PLANS[0].priceUsd}–${API_UNLIMITED_PLANS[API_UNLIMITED_PLANS.length - 1].priceUsd}
                </div>
                <p style={{ margin: "0.2rem 0 0", fontSize: "0.8rem", color: "var(--slate-muted)" }}>
                  Weekly ($14) to Lifetime ($69) passes, plus Unlimited REST API keys from ${API_UNLIMITED_PLANS[0].priceUsd}/mo.
                </p>
              </div>
              <Link href="/pricing#passes" className="pine-submit-btn" style={{ textDecoration: "none", textAlign: "center" }}>
                View Passes &amp; API →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Top FAQs & Final CTA */}
      <section className="paper-scope" style={{ padding: "0 max(1rem, 3%) 4rem" }}>
        <div style={{ maxInlineSize: "960px", marginInline: "auto", display: "grid", gap: "1.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
            <h2 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 500 }}>Quick Answers</h2>
            <Link href="/faq" style={{ color: "var(--pine)", fontWeight: 700, fontSize: "0.86rem" }}>
              Read all {MAIN_FAQS.length} FAQs →
            </Link>
          </div>
          <SmoothFaqAccordion items={landingFaqs} defaultOpenIndex={0} />

          <div
            className="slate-scope"
            style={{
              marginBlockStart: "0.75rem",
              backgroundColor: "var(--slate)",
              color: "var(--ivory)",
              borderRadius: "1rem",
              border: "1px solid var(--border-slate)",
              padding: "clamp(1.25rem, 3vw, 1.75rem)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "1rem",
            }}
          >
            <div style={{ maxInlineSize: "52ch" }}>
              <strong style={{ fontSize: "1.2rem", display: "block" }}>Ready to run your first lookup?</strong>
              <span style={{ fontSize: "0.84rem", color: "rgba(255,252,245,0.78)" }}>
                Create a free {freeDailyLimit}/day account in 15 seconds, unlock an existing passcode, or redeem an INR voucher.
              </span>
            </div>
            <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
              <button type="button" className="pine-submit-btn" onClick={onStartFreeSignup}>
                <LayersIcon width={14} height={14} />
                <span>Start Free ({freeDailyLimit}/day)</span>
              </button>
              <button type="button" className="slate-btn" onClick={onFocusSignIn}>
                Sign In with Passcode
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
