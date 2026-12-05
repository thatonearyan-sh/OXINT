"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { buildBuyerApiKitHtml } from "@/lib/api-docs-kit";
import { apiServers, deploymentApi } from "@/lib/api-locations";
import { endpoints, retryContract } from "@/lib/api-catalog";
import { examples, signatureExample } from "./api-examples";
import "./developer-api.css";

const presets = {
  account: null,
  health: null,
  usage: null,
  estimate: { query: "sample@example.org", limit: 100 },
  tools: { action: "address", country: "IN", count: 1 },
  enrich: { items: [{ type: "domain", value: "example.org" }] },
  search: { query: "sample@example.org", mode: "smart", limit: 100 },
};
type Live = keyof typeof presets;

function downloadHtmlKit(serverUrl: string) {
  const html = buildBuyerApiKitHtml({ serverUrl });
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "oxint-api-guide.html";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Playground({ onServerChange }: { onServerChange: (url: string) => void }) {
  const [servers, setServers] = useState([deploymentApi]);
  const [base, setBase] = useState(deploymentApi);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const { choices, preferred } = apiServers(window.location.origin, process.env.NEXT_PUBLIC_API_BASE_URL);
    setServers(choices);
    setBase(preferred);
    onServerChange(preferred);
    setReady(true);
  }, [onServerChange]);
  const [endpoint, setEndpoint] = useState<Live>("account");
  const [input, setInput] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState<{ status: number; duration: number; id: string; timing?: string; keyState?: string; json: string; windows: string[] } | null>(null);
  const [error, setError] = useState("");
  async function execute(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setOutput(null);
    let body;
    if (presets[endpoint] !== null) {
      try { body = JSON.stringify(JSON.parse(input)); } catch { setError("Enter valid JSON before sending."); return; }
    }
    setBusy(true);
    const start = performance.now();
    try {
      const url = endpoint === "usage" ? base + "/usage?limit=25" : base + "/" + endpoint;
      const res = await fetch(url, { method: endpoints[endpoint].method, body,
        credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(65000),
        headers: { Authorization: "Bearer " + key.trim(), ...(body ? { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() } : {}) } });
      const data = await res.json();
      setOutput({ status: res.status, duration: Math.round(performance.now() - start), id: res.headers.get("X-Request-Id") || data.requestId,
        timing: res.headers.get("Server-Timing") || undefined, keyState: data.status && endpoint === "account" ? String(data.status) : data.keyStatus ? String(data.keyStatus) : undefined,
        json: JSON.stringify(data, null, 2), windows: ["Second","Minute","Hour","Day"].flatMap(w => {
          const left = res.headers.get("X-RateLimit-Remaining-" + w);
          return left === null ? [] : [left + "/" + res.headers.get("X-RateLimit-Limit-" + w) + " per " + w.toLowerCase()];
        }) });
    } catch { setError("Could not read a response. Check your connection and key origin policy."); }
    finally { setBusy(false); }
  }
  return <article className="ivory-card dev-card" id="live"><h2>Try It Live</h2>
    <form onSubmit={execute} className="dev-fields">
      <label>API server<select value={base} disabled={busy || !ready} onChange={e => {
        if (servers.includes(e.target.value)) { setBase(e.target.value); onServerChange(e.target.value); setOutput(null); setError(""); }
      }}>{servers.map((url,i) => <option key={url} value={url}>{i === 0 ? "Current deployment · " : ""}{url}</option>)}</select></label>
      <label>Endpoint<select value={endpoint} disabled={busy} onChange={e => {
        const next = e.target.value as Live; setEndpoint(next); setInput(presets[next] ? JSON.stringify(presets[next], null, 2) : ""); setOutput(null); setError("");
      }}>{(Object.keys(presets) as Live[]).map(k => <option key={k} value={k}>{endpoints[k].method} /v1/{k}</option>)}</select></label>
      <label>API key<input type="password" autoComplete="off" spellCheck={false} required value={key} onChange={e => setKey(e.target.value)} /></label>
      <small>The key stays in this page’s memory and is available to this browser session. Requests go directly to the selected API server.</small>
      {presets[endpoint] !== null && <label>Request JSON<textarea rows={6} value={input} spellCheck={false} onChange={e => setInput(e.target.value)} /></label>}
      <button className="pine-submit-btn" disabled={busy || !ready}>{busy ? "Sending…" : "Send request"}</button>
      <small>{["tools","enrich","search"].includes(endpoint) ? "Each submission starts a new billable operation at your key’s rate." : "This check is free and outside work rate buckets."}</small>
    </form>{error && <p role="alert">{error}</p>}
    {output && <section aria-label="Response"><p role="status">HTTP {output.status} · {output.duration} ms · <code>{output.id}</code>{output.keyState ? <> · Key status: <strong>{output.keyState.toUpperCase()}</strong></> : null}</p>
    {output.timing && <p><small>Server timings: <code>{output.timing}</code>. Server total starts inside the API handler; browser time also includes time outside it and response transfer.</small></p>}
    <div className="entity-chip-wrap">{output.windows.map(w => <span className="entity-chip" key={w}>{w}</span>)}</div><pre>{output.json}</pre></section>}
  </article>;
}

export function ApiDocsView() {
  const [lang, setLang] = useState<keyof typeof examples>("cURL");
  const [notice, setNotice] = useState("");
  const [activeServer, setActiveServer] = useState(deploymentApi);
  return <section className="paper-scope developer-api"><div className="dev-wrap">
    <header><h1>OXINT Developer API v1</h1><p>Authenticate with a Bearer token or the x-api-key header at <code>{deploymentApi}</code>. The dedicated endpoint is <code>https://api.oxint.in/v1</code>.</p>
      <div className="dev-actions"><Link className="pine-submit-btn" href="/api-access">Open Key Studio</Link>
      <button type="button" className="paper-btn" onClick={() => downloadHtmlKit(activeServer)}>Download Offline Docs Kit (.html)</button>
      <a className="paper-btn" href="/api/v1/openapi.json" download="oxint-openapi.json">Download OpenAPI 3.1 JSON</a><a className="paper-btn" href="#live">Try It Live</a></div></header>
    <article className="ivory-card dev-card"><h2>Developer toolkit</h2><p>Install the Python SDK and CLI with <code>pip install oxint</code>, or install the Node.js CLI with <code>npm install -g @thatonearyan/oxint</code>. Use <code>oxint login</code> to sign in with your account passcode, or <code>oxint get-key</code> to open API-key plans. An account passcode and a developer API key are different.</p><p>Download the Python, Node.js and PHP SDKs, account CLIs and Postman collection. API-key requests use the live API and may charge your key. The account CLI uses your shared free allowance.</p><div className="dev-actions"><a className="paper-btn" href="/assets/developer/oxint-developer-toolkit.zip" download>Download developer toolkit</a><a className="paper-btn" href="/assets/developer/OXINT.postman_collection.json" download>Download Postman collection</a></div><small>Use environment variables for API keys. See the included README for local installation and usage.</small></article>
    <article className="ivory-card dev-card"><h2>Address &amp; certificate examples</h2><p>Address fixtures support IN, US, UK, DE, CA, AU and AE. Location lists are selected samples; postal codes may be missing or approximate. These are synthetic fixtures, not delivery addresses. Phone values are fictional examples; India and UAE use invalid placeholders. Indian postal data includes <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>).</p><pre>{JSON.stringify({ action: "address", country: "IN", state: "Jharkhand", city: "Bokaro Steel City", count: 2 }, null, 2)}</pre><p>For a certificate, send this to POST /v1/enrich. It uses the existing domain_dns scope; a trusted certificate does not prove a site is safe.</p><pre>{JSON.stringify({ type: "ssl", value: "example.org" }, null, 2)}</pre><p>At 1×, tools cost $0.002 per request (up to 20 addresses); enrichment costs $0.005 per successful unique item, including cache hits. Custom multipliers apply. Unlimited keys have no per-call deduction.</p></article>
    <article className="ivory-card dev-card"><h2>Endpoint reference</h2>
      {Object.entries(endpoints).map(([path, e]) => <details key={path} className="dev-detail"><summary><code>{e.method} /v1/{path}</code> · {e.summary}</summary><p>{e.description}</p></details>)}
    </article><Playground onServerChange={setActiveServer} />
    <article className="ivory-card dev-card"><h2>Requests and retries</h2>
      <p>Rate Guard allows 3 requests per second, 120 per minute, 600 per hour and 4,500 per day. Read the X-RateLimit-Limit and X-RateLimit-Remaining headers for Second, Minute, Hour and Day. A 429 includes Retry-After in seconds.</p>
      <p>Browser request time includes network and response transfer. The Server-Timing header breaks down server authentication, rate checks, operation and activity recording. It is diagnostic, not an uptime measure.</p>
      <p>{retryContract}</p><p>Set OXINT_KEY in your own environment. Examples default to oxint.vercel.app. Set OXINT_API_BASE to https://api.oxint.in/v1 to use the dedicated domain. Each example generates synthetic address data. Python uses Requests, PHP uses the cURL extension.</p>
      <div className="dev-actions">{(Object.keys(examples) as (keyof typeof examples)[]).map(k => <button className={lang === k ? "pine-submit-btn" : "paper-btn"} aria-pressed={lang === k} key={k} onClick={() => {setLang(k);setNotice("");}}>{k}</button>)}</div>
      <pre>{examples[lang]}</pre><button className="paper-btn" onClick={async () => {
        try { await navigator.clipboard.writeText(examples[lang]); setNotice("Example copied."); } catch { setNotice("Select the example to copy it."); }
      }}>Copy example</button><span role="status">{notice}</span>
    </article>
    <article className="ivory-card dev-card"><h2>Access policies and webhooks</h2><p>IP rules accept exact addresses and CIDRs. An origin-restricted key requires a matching Origin. Referer is checked only when Origin is absent. Non-browser clients must send an allowed Origin explicitly. Authentication is required on every protected endpoint. Monthly spend limits reset at midnight UTC on the first of each month.</p>
    <p>Configure a public HTTPS receiver in Key Studio. Copy the signing secret at setup or rotation. Each successful billable operation queues one api.request.completed event. Its JSON contains id, timestamp, type and data with endpoint, action, requestId and chargedUsd.</p>
    <p>Verify the X-Oxint-Signature header using the timestamp header, a period and the exact raw body bytes. Check the timestamp within five minutes and store the signed body’s event ID atomically with processing. Duplicate deliveries share the same ID. Return 2xx to acknowledge. Delivery is asynchronous. The built-in worker checks the queue daily at midnight UTC. An external scheduler can trigger it every minute. Retries become eligible after increasing delays up to one hour, for ten attempts. Actual delivery waits for the next worker run. In Key Studio, open “Usage, cost and webhook delivery” to see the latest event, delivery state and attempt count. Completed events remain visible for about 24 hours. Changing the destination or signing secret cancels queued events for the previous configuration.</p><pre>{signatureExample}</pre></article>
  </div></section>;
}
