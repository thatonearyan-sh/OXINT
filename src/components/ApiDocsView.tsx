"use client";

import { useState } from "react";
import Link from "next/link";
import { API_RATE_LIMIT_WINDOWS, OFFER_CATALOG } from "@/lib/offers";
import { CopyIcon } from "./Icons";

type LangTab = "curl" | "python" | "node" | "php";

const SNIPPETS: Record<LangTab, string> = {
  curl: `curl -X POST https://api.oxint.in/v1/search \\
  -H "Authorization: Bearer ox_live_YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "query": "+919810123456",
    "limit": 100,
    "mode": "smart"
  }'`,
  python: `import requests

res = requests.post(
    "https://api.oxint.in/v1/search",
    headers={"Authorization": "Bearer ox_live_YOUR_API_KEY"},
    json={"query": "+919810123456", "limit": 100, "mode": "smart"},
    timeout=25,
)
print(res.status_code, res.json())`,
  node: `const res = await fetch("https://api.oxint.in/v1/search", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ox_live_YOUR_API_KEY",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    query: ["example@gmail.com", "+919810123456"],
    limit: 100,
    mode: "smart",
  }),
});
const data = await res.json();
console.log(data);`,
  php: `<?php
$ch = curl_init("https://api.oxint.in/v1/search");
curl_setopt_array($ch, [
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_POST => true,
  CURLOPT_HTTPHEADER => [
    "Authorization: Bearer ox_live_YOUR_API_KEY",
    "Content-Type: application/json"
  ],
  CURLOPT_POSTFIELDS => json_encode(["query" => "+919810123456", "limit" => 100])
]);
$response = curl_exec($ch);
curl_close($ch);
echo $response;`,
};

export function ApiDocsView() {
  const [lang, setLang] = useState<LangTab>("curl");
  const [copied, setCopied] = useState(false);

  return (
    <section className="paper-scope" style={{ padding: "2.25rem max(1rem, 3%) 4rem" }}>
      <div style={{ maxInlineSize: "1200px", marginInline: "auto", display: "grid", gap: "1.5rem" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
          <div>
            <span className="font-mono" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--pine)", textTransform: "uppercase" }}>
              OXINT REST API v1
            </span>
            <h1 style={{ margin: "0.2rem 0 0", fontSize: "clamp(1.65rem, 3.2vw, 2.3rem)", fontWeight: 500 }}>
              API Documentation &amp; Integration Guide
            </h1>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <Link href="/api-access" className="pine-submit-btn" style={{ textDecoration: "none" }}>
              Create API Key →
            </Link>
            <Link href="/pricing#api" className="paper-btn" style={{ textDecoration: "none" }}>
              Unlimited API Pricing
            </Link>
          </div>
        </div>

        {/* Quick Nav Pills */}
        <nav style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }} aria-label="Documentation sections">
          {[
            { href: "#auth", label: "Authentication" },
            { href: "#limits", label: "Rate Limits" },
            { href: "#search", label: "POST /v1/search" },
            { href: "#enrich", label: "POST /v1/enrich" },
            { href: "#tools", label: "POST /v1/tools" },
            { href: "#account", label: "GET /v1/account" },
            { href: "#errors", label: "Error Codes" },
          ].map((item) => (
            <a key={item.href} href={item.href} className="paper-btn" style={{ textDecoration: "none", fontSize: "0.78rem", padding: "0.3rem 0.65rem" }}>
              {item.label}
            </a>
          ))}
        </nav>

        {/* Auth & Code Playground */}
        <article id="auth" className="ivory-card" style={{ padding: "1.4rem", display: "grid", gap: "0.9rem" }}>
          <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 500 }}>1. Authentication &amp; Quickstart</h2>
          <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--slate-muted)", lineHeight: 1.55 }}>
            Base endpoints: <code className="font-mono">https://api.oxint.in/v1/...</code> (or <code className="font-mono">https://oxint.in/api/v1/...</code>). Pass your <code className="font-mono">ox_live_...</code> key using either{" "}
            <code className="font-mono">Authorization: Bearer ox_live_...</code> or{" "}
            <code className="font-mono">x-api-key: ox_live_...</code>. Metered keys deduct from your USD wallet ($10 = 750 standard lookups); Unlimited API keys make zero per-request deductions within active duration.
          </p>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
            <div style={{ display: "flex", gap: "0.35rem" }}>
              {(["curl", "python", "node", "php"] as LangTab[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  className={lang === l ? "pine-submit-btn" : "paper-btn"}
                  style={{ fontSize: "0.74rem", padding: "0.26rem 0.6rem", textTransform: "uppercase" }}
                  onClick={() => setLang(l)}
                >
                  {l}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="paper-btn"
              style={{ fontSize: "0.74rem", padding: "0.26rem 0.6rem" }}
              onClick={() => {
                navigator.clipboard?.writeText(SNIPPETS[lang]);
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              }}
            >
              <CopyIcon width={13} height={13} />
              <span>{copied ? "Copied ✓" : "Copy Snippet"}</span>
            </button>
          </div>

          <pre
            className="slate-scope font-mono"
            style={{
              margin: 0,
              padding: "1rem 1.15rem",
              borderRadius: "0.7rem",
              backgroundColor: "var(--slate)",
              color: "var(--ivory)",
              fontSize: "0.78rem",
              overflowX: "auto",
              lineHeight: 1.5,
            }}
          >
            {SNIPPETS[lang]}
          </pre>
        </article>

        {/* Rate Limits */}
        <article id="limits" className="ivory-card" style={{ padding: "1.4rem", display: "grid", gap: "0.8rem" }}>
          <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 500 }}>2. Multi-Window Rate Limits</h2>
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--slate-muted)" }}>
            Every API key enforces 4 concurrent atomic windows simultaneously. Responses include <code className="font-mono">X-RateLimit-Remaining-*</code> headers and HTTP <code className="font-mono">429</code> + <code className="font-mono">Retry-After</code> on overflow.
          </p>
          <div className="table-scroll">
            <table className="ledger-table">
              <thead>
                <tr><th>Window</th><th>Limit</th><th>Response Header</th><th>Purpose</th></tr>
              </thead>
              <tbody>
                <tr><td>Per Second</td><td className="font-mono">{API_RATE_LIMIT_WINDOWS.perSecond} req / 1s</td><td className="font-mono">X-RateLimit-Remaining-Second</td><td>Micro-burst concurrency control</td></tr>
                <tr><td>Per Minute</td><td className="font-mono">{API_RATE_LIMIT_WINDOWS.perMinute} req / 1m</td><td className="font-mono">X-RateLimit-Remaining-Minute</td><td>Sustained 2 req/s average throughput</td></tr>
                <tr><td>Per Hour</td><td className="font-mono">{API_RATE_LIMIT_WINDOWS.perHour} req / 1h</td><td className="font-mono">X-RateLimit-Remaining-Hour</td><td>Hourly fair-use guard</td></tr>
                <tr><td>Daily (24h)</td><td className="font-mono">{API_RATE_LIMIT_WINDOWS.perDay.toLocaleString()} req / 24h</td><td className="font-mono">X-RateLimit-Remaining-Day</td><td>Maximum daily API ceiling</td></tr>
              </tbody>
            </table>
          </div>
        </article>

        {/* Endpoints Reference */}
        <div style={{ display: "grid", gap: "1rem" }}>
          <article id="search" className="ivory-card" style={{ padding: "1.35rem", display: "grid", gap: "0.65rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <code className="font-mono" style={{ padding: "0.18rem 0.5rem", borderRadius: "0.35rem", backgroundColor: "var(--pine)", color: "var(--ivory)", fontSize: "0.75rem", fontWeight: 700 }}>POST</code>
              <strong className="font-mono">/api/v1/search</strong>
            </div>
            <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--slate-muted)" }}>
              Run single or batch (up to 25 targets) OSINT searches. Classifies target automatically and enforces checked key scopes (<code className="font-mono">email</code>, <code className="font-mono">phone</code>, <code className="font-mono">identity</code>, <code className="font-mono">vehicle</code>, <code className="font-mono">ip_leak</code>, <code className="font-mono">composite</code>, <code className="font-mono">batch</code>).
            </p>
            <pre className="font-mono" style={{ margin: 0, padding: "0.85rem", borderRadius: "0.55rem", backgroundColor: "var(--paper)", fontSize: "0.76rem", overflowX: "auto" }}>
{`// Request JSON
{
  "query": "example@gmail.com" | ["example@gmail.com", "+919810123456"],
  "limit": 100,        // 100..10000 (default 100; $0.01333/query at limit=100)
  "mode": "smart",     // "smart" | "exact" | "raw"
  "lang": "en"
}`}
            </pre>
          </article>

          <article id="enrich" className="ivory-card" style={{ padding: "1.35rem", display: "grid", gap: "0.65rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <code className="font-mono" style={{ padding: "0.18rem 0.5rem", borderRadius: "0.35rem", backgroundColor: "var(--pine)", color: "var(--ivory)", fontSize: "0.75rem", fontWeight: 700 }}>POST</code>
              <strong className="font-mono">/api/v1/enrich</strong>
            </div>
            <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--slate-muted)" }}>
              Run IP Geo/ASN (<code className="font-mono">ip_leak</code>), Domain DNS &amp; RDAP (<code className="font-mono">domain_dns</code>), RBI IFSC, or India Pincode (<code className="font-mono">bank_post</code>). Metered: $0.005/call.
            </p>
            <pre className="font-mono" style={{ margin: 0, padding: "0.85rem", borderRadius: "0.55rem", backgroundColor: "var(--paper)", fontSize: "0.76rem", overflowX: "auto" }}>
{`{ "type": "ip" | "domain" | "ifsc" | "pincode", "value": "8.8.8.8" }`}
            </pre>
          </article>

          <article id="tools" className="ivory-card" style={{ padding: "1.35rem", display: "grid", gap: "0.65rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <code className="font-mono" style={{ padding: "0.18rem 0.5rem", borderRadius: "0.35rem", backgroundColor: "var(--pine)", color: "var(--ivory)", fontSize: "0.75rem", fontWeight: 700 }}>POST</code>
              <strong className="font-mono">/api/v1/tools</strong>
            </div>
            <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--slate-muted)" }}>
              Decode PAN structures (<code className="font-mono">pan_decoder</code>) or generate realistic Country/State/City identities &amp; addresses (<code className="font-mono">address_gen</code>). Metered: $0.002/call.
            </p>
            <pre className="font-mono" style={{ margin: 0, padding: "0.85rem", borderRadius: "0.55rem", backgroundColor: "var(--paper)", fontSize: "0.76rem", overflowX: "auto" }}>
{`{ "action": "pan", "pan": ["ABCPD1234E"] }
// OR
{ "action": "address", "country": "IN", "state": "Maharashtra", "city": "Mumbai", "count": 5 }`}
            </pre>
          </article>

          <article id="account" className="ivory-card" style={{ padding: "1.35rem", display: "grid", gap: "0.65rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <code className="font-mono" style={{ padding: "0.18rem 0.5rem", borderRadius: "0.35rem", backgroundColor: "var(--slate)", color: "var(--mist)", fontSize: "0.75rem", fontWeight: 700 }}>GET</code>
              <strong className="font-mono">/api/v1/account</strong>
            </div>
            <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--slate-muted)" }}>
              Check key type, active status, expiry date, scoped permissions, owner USD balance, and approximate remaining lookups (no rate-limit deduction).
            </p>
          </article>
        </div>

        {/* Scopes & Errors */}
        <article id="errors" className="ivory-card" style={{ padding: "1.4rem", display: "grid", gap: "0.85rem" }}>
          <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 500 }}>3. Available Scopes &amp; Status Codes</h2>
          <div className="entity-chip-wrap">
            {OFFER_CATALOG.map((o) => (
              <span key={o.id} className="entity-chip font-mono" style={{ fontSize: "0.72rem" }}>
                {o.id} ({o.label})
              </span>
            ))}
          </div>
          <div className="table-scroll">
            <table className="ledger-table">
              <thead>
                <tr><th>HTTP</th><th>Code</th><th>Meaning</th></tr>
              </thead>
              <tbody>
                <tr><td className="font-mono">401</td><td className="font-mono">INVALID_API_KEY / API_KEY_EXPIRED</td><td>Missing, revoked, or expired key.</td></tr>
                <tr><td className="font-mono">402</td><td className="font-mono">INSUFFICIENT_CREDITS</td><td>Metered key owner balance too low — top up via Checkout.</td></tr>
                <tr><td className="font-mono">403</td><td className="font-mono">FORBIDDEN_API_SCOPE</td><td>Endpoint or query type not enabled in key checkboxes.</td></tr>
                <tr><td className="font-mono">429</td><td className="font-mono">API_RATE_LIMIT</td><td>Window cap (3/s, 120/m, 600/h, or 4,500/24h) hit; obey Retry-After.</td></tr>
              </tbody>
            </table>
          </div>
        </article>
      </div>
    </section>
  );
}
