import { fieldDisplayFont, fieldDisplayLicense } from "./field-display-font.ts";
import { endpoints } from "./api-catalog.ts";
import { deploymentApi, dedicatedApi } from "./api-locations.ts";
import { ALL_OFFER_IDS, OFFER_CATALOG, type OfferId } from "./offers.ts";

export interface BuyerKitOptions {
  keyName?: string | null;
  allowedOffers?: OfferId[] | null;
  serverUrl?: string | null;
  expiresAt?: string | null;
  billingMode?: "prepaid" | "unlimited" | "account_wallet" | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function relevantEndpoints(allowed?: OfferId[] | null) {
  const scopes = allowed && allowed.length ? new Set(allowed) : null;
  return Object.entries(endpoints).filter(([path]) => {
    if (!scopes) return true;
    if (["account", "health", "usage", "openapi.json"].includes(path)) return true;
    if (path === "tools") return ["pan_decoder", "bank_post", "vehicle", "phone", "address_gen"].some((s) => scopes.has(s as OfferId));
    if (path === "enrich") return ["domain_dns", "ip_leak", "bank_post"].some((s) => scopes.has(s as OfferId));
    if (path === "search" || path === "estimate") return ["email", "phone", "identity", "vehicle", "ip_leak", "composite", "batch"].some((s) => scopes.has(s as OfferId));
    return true;
  });
}

export function buildBuyerApiKitHtml(options: BuyerKitOptions = {}): string {
  const scopes = options.allowedOffers?.length ? options.allowedOffers : [...ALL_OFFER_IDS];
  const scopeMeta = OFFER_CATALOG.filter((o) => scopes.includes(o.id)).map(({ id, label, shortDesc }) => ({
    id,
    label,
    shortDesc,
  }));
  const defaultServer = options.serverUrl?.trim() || deploymentApi;
  const visibleEndpoints = relevantEndpoints(scopes).map(([path, entry]) => ({
    path,
    method: entry.method,
    summary: entry.summary,
    description: entry.description,
  }));
  const titleText = options.keyName ? `OXINT API Kit · ${options.keyName}` : "OXINT Developer API v1 · Offline Docs & Key Console";
  const presets = {
    account: null,
    health: null,
    usage: null,
    ...(visibleEndpoints.some((e) => e.path === "estimate") ? { estimate: { query: "sample@example.org", limit: 100 } } : {}),
    ...(visibleEndpoints.some((e) => e.path === "tools")
      ? {
          tools: scopes.includes("address_gen")
            ? { action: "address", country: "IN", count: 1 }
            : scopes.includes("pan_decoder")
            ? { action: "pan", pan: "ABCPD1234E" }
            : { action: "upi", upi: "sample@upi" },
        }
      : {}),
    ...(visibleEndpoints.some((e) => e.path === "enrich")
      ? {
          enrich: scopes.includes("domain_dns")
            ? { items: [{ type: "domain", value: "example.org" }] }
            : scopes.includes("bank_post")
            ? { items: [{ type: "pincode", value: "110001" }] }
            : { items: [{ type: "ip", value: "8.8.8.8" }] },
        }
      : {}),
    ...(visibleEndpoints.some((e) => e.path === "search") ? { search: { query: "sample@example.org", mode: "smart", limit: 100 } } : {}),
  };

  const configData = {
    servers: [...new Set([defaultServer, deploymentApi, dedicatedApi])],
    defaultServer,
    scopes: scopeMeta,
    endpoints: visibleEndpoints,
    presets,
    billingHint: options.billingMode || null,
    expiresHint: options.expiresAt || null,
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(titleText)}</title>
<style>
/* ${fieldDisplayLicense} */
@font-face{font-family:FieldDisplay;src:url(data:font/ttf;base64,${fieldDisplayFont}) format('truetype');font-weight:900;font-style:normal;font-display:swap}
:root{--paper:#e8e2d2;--ivory:#f7f1e4;--slate:#203832;--pine:#304c3e;--mist:#e7c2aa;--ink:#182c2b;--muted:#4e6255;--border:#b9b6a3;--red:#a43c30;--warn:#794113;--warn-bg:#f8ead3;--danger:#8c3027;--danger-bg:#f8e6de;--ok:#21513f;--ok-bg:#e0eadb}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.6 Arial,system-ui,sans-serif}button,input,select,textarea{font:inherit}button{cursor:pointer}a{color:inherit} :focus-visible{outline:3px solid var(--red);outline-offset:3px}
.wrap{width:min(90%,1120px);margin:0 auto}.hero{background:var(--slate);color:#f8f1e2;position:relative;overflow:hidden;border-bottom:6px solid var(--red)}
.hero:after{content:"";position:absolute;right:-55px;bottom:-180px;width:420px;height:420px;border:1px solid #e7c2aa55;border-radius:50%;box-shadow:0 0 0 45px #203832,0 0 0 46px #e7c2aa38,0 0 0 90px #203832,0 0 0 91px #e7c2aa25;pointer-events:none}
.hero .wrap{position:relative;z-index:1;padding:0 0 clamp(34px,6vw,72px)}.masthead{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:1px solid #f8f1e245;min-height:75px}.wordmark{font:italic 900 29px/1 Georgia,serif;letter-spacing:-.09em}.issue,.eyebrow{font:700 10px/1.4 Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#e7c2aa}.hero-copy{max-width:760px;padding-top:clamp(38px,6vw,78px)}.hero h1{font:900 clamp(54px,8.5vw,116px)/.84 FieldDisplay,Impact,sans-serif;letter-spacing:.005em;text-transform:uppercase;margin:12px 0 20px;overflow-wrap:anywhere}.hero p{margin:0;max-width:54ch;color:#eadfcd;font-size:15px;line-height:1.6}.hero .guide-name{margin:0 0 12px;color:#e7c2aa;font-weight:700}.jump-links{display:flex;flex-wrap:wrap;gap:8px;margin-top:28px}.jump-links a{padding:10px 13px;border:1px solid #e7c2aa88;color:#f8f1e2;text-decoration:none;font:700 12px/1.3 Arial,sans-serif}.jump-links a:hover{background:#f8f1e2;color:var(--slate)}
main.wrap{padding:clamp(24px,4vw,44px) 0 70px;display:grid;gap:18px}.card{background:var(--ivory);border:1px solid var(--border);padding:clamp(20px,3vw,38px);display:grid;gap:18px;min-width:0;position:relative}.card:before{content:"";position:absolute;left:0;top:0;height:4px;width:100%;background:var(--red)}.section-heading{display:flex;align-items:start;justify-content:space-between;gap:20px;border-bottom:1px solid var(--border);padding-bottom:17px}.section-heading>div{min-width:0}.section-kicker{display:block;color:var(--red);font:700 10px/1.4 Arial,sans-serif;letter-spacing:.15em;text-transform:uppercase;margin-bottom:7px}.section-heading h2{margin:0;color:var(--slate);font:900 clamp(32px,4vw,47px)/.92 FieldDisplay,Impact,sans-serif;text-transform:uppercase;letter-spacing:.005em}.section-index{font:italic 700 38px/1 Georgia,serif;color:#9ba596;flex:none}.section-intro{margin:-5px 0 0;color:var(--muted);font-size:14px;max-width:70ch}
.row{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}label,.field-label{display:grid;gap:7px;font-size:12px;font-weight:700;color:var(--slate)}input,select,textarea{width:100%;min-width:0;padding:12px;border:1px solid #9eaa98;border-radius:2px;background:#fffaf0;color:var(--ink);font:13px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace}input,select{min-height:46px}textarea{resize:vertical}input:focus,select:focus,textarea:focus{border-color:var(--red)}
.btns{display:flex;flex-wrap:wrap;gap:8px;align-items:center}button{min-height:44px;border-radius:2px;padding:10px 15px;font:700 12px/1.3 Arial,sans-serif;border:1px solid #a3aa99;background:#f5eedf;color:var(--slate);transition:background .2s,color .2s,border-color .2s}button:hover:not(:disabled){background:var(--slate);border-color:var(--slate);color:#fff8eb}button.primary{background:var(--red);border-color:var(--red);color:#fff8eb}button.primary:hover:not(:disabled){background:var(--slate);border-color:var(--slate)}button:disabled{opacity:.6;cursor:wait}
.pill{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;font:700 11px/1.3 Arial,sans-serif;text-transform:uppercase}.pill.active{background:var(--ok-bg);color:var(--ok)}.pill.warn{background:var(--warn-bg);color:var(--warn)}.pill.danger{background:var(--danger-bg);color:var(--danger)}.pill.muted{background:#e4e2d6;color:var(--slate)}.stats{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr));margin:0}.stat{background:var(--paper);border:1px solid var(--border);padding:12px}.stat dt{font-size:10px;color:var(--muted);text-transform:uppercase;font-weight:700;letter-spacing:.08em}.stat dd{margin:5px 0 0;font:700 14px/1.3 ui-monospace,monospace;overflow-wrap:anywhere}.chips{display:flex;flex-wrap:wrap;gap:6px}.chip{background:var(--paper);border:1px solid var(--border);padding:4px 8px;font:600 11px/1.4 ui-monospace,monospace}
pre{margin:0;background:#1c302b;color:#f5eee1;padding:18px;overflow:auto;max-width:100%;font:12px/1.65 ui-monospace,SFMono-Regular,Menlo,monospace;tab-size:2}code{overflow-wrap:anywhere}table{width:100%;min-width:550px;border-collapse:collapse;font-size:12px}th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--border)}th{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}.note{font-size:12px;color:var(--muted);margin:0}.alert{padding:12px 14px;font-size:13px;font-weight:600;border:1px solid var(--border)}.hidden{display:none!important}.endpoint-entry{padding:15px 0;border-bottom:1px solid var(--border)}.endpoint-entry strong{font:700 13px/1.4 ui-monospace,monospace;overflow-wrap:anywhere}.endpoint-entry .note{margin-top:6px;line-height:1.6}.guide-footer{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:20px 0;border-top:1px solid #20383266;font:700 10px/1.4 Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
@media(max-width:600px){.wrap{width:calc(100% - 36px)}.hero:after{width:260px;height:260px;bottom:-160px;right:-130px}.hero h1{font-size:clamp(48px,14vw,72px)}.masthead{min-height:66px}.issue{font-size:9px;text-align:right}.card{padding:21px}.section-index{font-size:30px}.section-heading h2{font-size:35px}.jump-links a{flex:1 1 auto;text-align:center}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}button{transition:none}}
</style>
</head>
<body>
<header class="hero"><div class="wrap">
  <div class="masthead"><span class="wordmark">OXINT</span><span class="issue">FIELD NOTES / DEVELOPER EDITION</span></div>
  <div class="hero-copy"><span class="eyebrow">THE OXINT API / YOUR FIELD GUIDE</span>
  <h1>Build with<br />OXINT.</h1>
  ${options.keyName ? `<p class="guide-name">API guide · ${escapeHtml(options.keyName)}</p>` : ""}
  <p>A practical guide to your OXINT API. Check your key, try a request and keep the reference close at hand.</p>
  <nav class="jump-links" aria-label="Guide sections"><a href="#key-status">Key status ↘</a><a href="#tester">Try a request ↘</a><a href="#reference">Code &amp; reference ↘</a></nav></div>
</div></header>
<main class="wrap">
  <section class="card" id="key-status">
    <div class="section-heading"><div><span class="section-kicker">YOUR ACCESS / 01</span><h2>Key status &amp; balance</h2></div><span class="section-index" aria-hidden="true">01</span></div>
    <p class="section-intro">Check your key, balance and recent activity. Your key stays in this page’s memory.</p>
    <div class="row">
      <label>API Server
        <select id="server"></select>
      </label>
      <label>Your Personal API Key (stays local in browser memory)
        <input id="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="ox_live_..." />
      </label>
    </div>
    <div class="btns">
      <button id="checkBtn" class="primary" type="button">Check Key Balance, Status &amp; History</button>
      <button id="clearBtn" type="button">Clear Key</button>
    </div>
    <div id="statusAlert" class="alert hidden" role="status" aria-live="polite"></div>
    <div id="statusSummary" class="hidden" style="display:grid;gap:14px;">
      <div class="btns" id="statusHeader"></div>
      <dl class="stats" id="kpiGrid"></dl>
      <div><strong style="font-size:12px;">Enabled Scopes</strong><div class="chips" id="scopeChips" style="margin-top:6px;"></div></div>
      <div><strong style="font-size:12px;">Rate Guard Windows (Remaining / Limit)</strong><div class="chips" id="rateChips" style="margin-top:6px;"></div></div>
      <div>
        <strong style="font-size:12px;">Recent 30-Day Requests</strong>
        <div style="overflow:auto;margin-top:6px;" tabindex="0" role="region" aria-label="Recent API requests"><table id="usageTable"><thead><tr><th>Action</th><th>Status</th><th>Cost</th><th>Duration</th><th>Time</th></tr></thead><tbody></tbody></table></div>
      </div>
    </div>
  </section>

  <section class="card" id="tester">
    <div class="section-heading"><div><span class="section-kicker">THE WORKBENCH / 02</span><h2>Try a request</h2></div><span class="section-index" aria-hidden="true">02</span></div>
    <p class="section-intro">Choose an endpoint and edit the request before sending. Billable requests are charged at your key’s rate.</p>
    <div class="row">
      <label>Endpoint<select id="epSelect"></select></label>
      <div class="field-label">Request details<span class="note" style="font-weight:400;">Edit JSON below before sending</span></div>
    </div>
    <label id="bodyWrap">Request JSON<textarea id="epBody" rows="5" spellcheck="false"></textarea></label>
    <div class="btns">
      <button id="sendBtn" class="primary" type="button">Send Live Request</button>
      <span id="testerMeta" class="note" role="status" aria-live="polite"></span>
    </div>
    <pre id="testerOut" class="hidden" tabindex="0" role="region" aria-label="API response"></pre>
  </section>

  <section class="card" id="reference">
    <div class="section-heading"><div><span class="section-kicker">BUILD WITH OXINT / 03</span><h2>Code &amp; reference</h2></div><span class="section-index" aria-hidden="true">03</span></div>
    <p class="section-intro">Copy a starting point, then explore the endpoints available with this guide.</p>
    <div class="btns" id="langTabs"></div>
    <pre id="codeBlock" tabindex="0" role="region" aria-label="Code example"></pre>
    <div class="btns">
      <button id="copyCodeBtn" type="button">Copy Snippet</button>
      <span id="copyNote" class="note"></span>
    </div>
    <div id="endpointDocs" style="display:grid;gap:8px;margin-top:4px;"></div>
    ${scopes.includes("address_gen") ? '<p class="note">Address fixtures: IN, US, UK, DE, CA, AU and AE. Synthetic data is not verified for delivery; postal codes may be missing or approximate. At 1×, tools cost $0.002 per request, up to 20 addresses.</p><pre>{"action":"address","country":"IN","state":"Jharkhand","city":"Bokaro Steel City","count":2}</pre>' : ''}
    ${scopes.includes("domain_dns") ? '<p class="note">SSL certificates: POST /v1/enrich with a public domain, no URL or port. At 1×, enrichment is $0.005 per successful unique item, including cached results; custom multipliers apply.</p><pre>{"type":"ssl","value":"example.org"}</pre>' : ''}
    <p class="note">Pass your key via header <code>Authorization: Bearer YOUR_KEY</code> or <code>x-api-key: YOUR_KEY</code>. Include <code>Idempotency-Key</code> (random UUID per logical operation) on billable POSTs so retries never double-charge.</p>
  </section>
</main>
<footer class="wrap guide-footer"><span>OXINT / FIELD NOTES</span><span>Developer API · Keep exploring ↗</span></footer>
<script>
const CFG = ${safeJsonScript(configData)};
const $ = (id) => document.getElementById(id);
const serverSel = $("server"), keyInput = $("apiKey"), epSel = $("epSelect"), epBody = $("epBody");

CFG.servers.forEach((s, i) => {
  const opt = document.createElement("option");
  opt.value = s;
  opt.textContent = (i === 0 ? "Active · " : "") + s;
  serverSel.appendChild(opt);
});
serverSel.value = CFG.defaultServer;

Object.keys(CFG.presets).forEach((name) => {
  const ep = CFG.endpoints.find((e) => e.path === name) || { method: "GET" };
  const opt = document.createElement("option");
  opt.value = name;
  opt.textContent = ep.method + " /v1/" + name;
  epSel.appendChild(opt);
});
function syncPreset() {
  const val = CFG.presets[epSel.value];
  $("bodyWrap").classList.toggle("hidden", val === null);
  epBody.value = val ? JSON.stringify(val, null, 2) : "";
}
epSel.addEventListener("change", syncPreset);
syncPreset();

function makeSnippets(base) {
  return {
    "cURL": 'curl -sS "' + base + '/account" -H "Authorization: Bearer $OXINT_KEY"\\n\\n# Check preflight cost (free)\\ncurl -sS -X POST "' + base + '/estimate" -H "Authorization: Bearer $OXINT_KEY" -H "Content-Type: application/json" -d \\'{"query":"sample@example.org","limit":100}\\'',
    "Python": 'import os, uuid, requests\\nbase = os.environ.get("OXINT_API_BASE", "' + base + '")\\nheaders = {"Authorization": "Bearer " + os.environ["OXINT_KEY"], "Idempotency-Key": str(uuid.uuid4())}\\nprint(requests.get(base + "/account", headers=headers, timeout=30).json())',
    "Node.js": 'const base = process.env.OXINT_API_BASE || "' + base + '";\\nconst res = await fetch(base + "/account", { headers: { Authorization: "Bearer " + process.env.OXINT_KEY } });\\nconsole.log(await res.json());',
    "PHP": '<?php\\n$ch = curl_init("' + base + '/account");\\ncurl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => ["Authorization: Bearer " . getenv("OXINT_KEY")]]);\\necho curl_exec($ch);'
  };
}
let currentLang = "cURL";
function renderCode() {
  const snips = makeSnippets(serverSel.value);
  $("langTabs").replaceChildren();
  Object.keys(snips).forEach((lang) => {
    const b = document.createElement("button");
    b.type = "button";
    if (lang === currentLang) b.className = "primary";
    b.textContent = lang;
    b.onclick = () => { currentLang = lang; $("copyNote").textContent = ""; renderCode(); };
    $("langTabs").appendChild(b);
  });
  $("codeBlock").textContent = snips[currentLang];
}
serverSel.addEventListener("change", renderCode);
renderCode();
$("copyCodeBtn").onclick = async () => {
  try { await navigator.clipboard.writeText($("codeBlock").textContent); $("copyNote").textContent = "Copied."; }
  catch { $("copyNote").textContent = "Select and copy the snippet above."; }
};

CFG.endpoints.forEach((ep) => {
  const box = document.createElement("div");
  box.className = "endpoint-entry";
  const strong = document.createElement("strong");
  strong.textContent = ep.method + " /v1/" + ep.path + " — " + ep.summary;
  const p = document.createElement("p");
  p.className = "note";
  p.style.marginTop = "4px";
  p.textContent = ep.description;
  box.appendChild(strong);
  box.appendChild(p);
  $("endpointDocs").appendChild(box);
});

function showAlert(kind, msg) {
  const el = $("statusAlert");
  el.className = "alert " + kind;
  el.style.background = kind === "danger" ? "var(--danger-bg)" : kind === "warn" ? "var(--warn-bg)" : "var(--ok-bg)";
  el.style.color = kind === "danger" ? "var(--danger)" : kind === "warn" ? "var(--warn)" : "var(--ok)";
  el.textContent = msg;
  el.classList.remove("hidden");
}

function pillClass(status) {
  if (status === "active") return "active";
  if (status === "paused" || status === "scheduled") return "warn";
  if (["suspended", "expired", "revoked", "depleted", "spend_limit_reached", "quota_exhausted"].includes(status)) return "danger";
  return "muted";
}

function renderStatus(acc, healthRes, usage) {
  $("statusSummary").classList.remove("hidden");
  const k = acc.apiKey || {};
  const a = acc.account || {};
  const st = acc.status || k.status || "active";
  const hdr = $("statusHeader");
  hdr.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = k.name || "Your API Key";
  const badge = document.createElement("span");
  badge.className = "pill " + pillClass(st);
  badge.textContent = st.replace(/_/g, " ");
  hdr.appendChild(title);
  hdr.appendChild(badge);
  if (acc.statusReason) {
    const r = document.createElement("span");
    r.className = "note";
    r.textContent = "Note: " + acc.statusReason;
    hdr.appendChild(r);
  }
  const metrics = [
    ["Billing Mode", String(a.billingMode || k.billingMode || k.keyType || "—")],
    ["Remaining Balance", a.creditsUsd === null || a.creditsUsd === undefined ? "Unlimited" : "$" + Number(a.creditsUsd).toFixed(4)],
    ["Approx Searches Left", a.approxSearchesLeft === null || a.approxSearchesLeft === undefined ? "Unlimited" : String(a.approxSearchesLeft)],
    ["Expires", k.expiresAt ? new Date(k.expiresAt).toLocaleString() : k.slidingDurationDays ? k.slidingDurationDays + "d from 1st call" : "No expiry"],
    ["Total Calls", String(k.totalRequests ?? 0)],
    ["Total Spent", "$" + Number(k.totalSpentUsd ?? 0).toFixed(4)],
    ["Monthly Cap Left", a.monthlySpendRemainingUsd === null || a.monthlySpendRemainingUsd === undefined ? "No cap" : "$" + Number(a.monthlySpendRemainingUsd).toFixed(4)],
    ["Requests Left", a.totalRequestsRemaining === null || a.totalRequestsRemaining === undefined ? "No cap" : String(a.totalRequestsRemaining)],
  ];
  const grid = $("kpiGrid");
  grid.replaceChildren();
  metrics.forEach(([label, val]) => {
    const box = document.createElement("div");
    box.className = "stat";
    const dt = document.createElement("dt"); dt.textContent = label;
    const dd = document.createElement("dd"); dd.textContent = val;
    box.appendChild(dt); box.appendChild(dd);
    grid.appendChild(box);
  });
  const sc = $("scopeChips");
  sc.replaceChildren();
  (k.allowedOffers || []).forEach((s) => {
    const span = document.createElement("span"); span.className = "chip"; span.textContent = s; sc.appendChild(span);
  });
  const rc = $("rateChips");
  rc.replaceChildren();
  const rl = acc.rateLimits || {};
  const rem = healthRes && healthRes.remaining ? healthRes.remaining : null;
  [["Second", "perSecond", "second"], ["Minute", "perMinute", "minute"], ["Hour", "perHour", "hour"], ["Day", "perDay", "day"]].forEach(([lbl, limK, remK]) => {
    const span = document.createElement("span");
    span.className = "chip";
    span.textContent = lbl + ": " + (rem ? rem[remK] + "/" : "") + (rl[limK] ?? "—");
    rc.appendChild(span);
  });
  const tbody = $("usageTable").querySelector("tbody");
  tbody.replaceChildren();
  const recs = (usage && usage.records) || [];
  if (!recs.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td"); td.colSpan = 5; td.textContent = "No requests logged in the last 30 days.";
    tr.appendChild(td); tbody.appendChild(tr);
  } else {
    recs.forEach((r) => {
      const tr = document.createElement("tr");
      [r.endpoint + "/" + r.action, "HTTP " + r.status + (r.replayed ? " (replay)" : ""), "$" + Number(r.billedCostUsd || 0).toFixed(6), (r.durationMs ?? 0) + " ms", new Date(r.createdAt).toLocaleString()].forEach((cell) => {
        const td = document.createElement("td"); td.textContent = cell; tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }
}

$("checkBtn").onclick = async () => {
  const token = keyInput.value.trim();
  if (!token) { showAlert("warn", "Paste your ox_live_... API key first."); return; }
  $("checkBtn").disabled = true;
  $("statusAlert").classList.add("hidden");
  const base = serverSel.value;
  try {
    const headers = { Authorization: "Bearer " + token };
    const accRes = await fetch(base + "/account", { headers, cache: "no-store" });
    const accJson = await accRes.json();
    if (!accRes.ok || !accJson.ok) {
      $("statusSummary").classList.add("hidden");
      showAlert("danger", (accJson.code || "ERROR") + ": " + (accJson.error || "Unable to verify key."));
      return;
    }
    const [healthJson, usageJson] = await Promise.all([
      fetch(base + "/health", { headers, cache: "no-store" }).then((r) => r.json()).catch(() => null),
      fetch(base + "/usage?limit=20", { headers, cache: "no-store" }).then((r) => r.json()).catch(() => null),
    ]);
    renderStatus(accJson, healthJson && healthJson.ok ? healthJson : null, usageJson && usageJson.ok ? usageJson : null);
    if (accJson.status && accJson.status !== "active") {
      showAlert(accJson.status === "paused" || accJson.status === "scheduled" ? "warn" : "danger", "Key status is " + accJson.status.toUpperCase() + (accJson.statusReason ? " — " + accJson.statusReason : ""));
    } else {
      showAlert("active", "Key verified and operational.");
    }
  } catch {
    showAlert("danger", "Network error or origin blocked by this key's policy.");
  } finally {
    $("checkBtn").disabled = false;
  }
};

$("clearBtn").onclick = () => {
  keyInput.value = "";
  $("statusAlert").classList.add("hidden");
  $("statusSummary").classList.add("hidden");
};

$("sendBtn").onclick = async () => {
  const token = keyInput.value.trim();
  if (!token) { $("testerOut").textContent = "Paste your ox_live_... API key above first."; $("testerOut").classList.remove("hidden"); return; }
  const ep = epSel.value;
  const meta = CFG.endpoints.find((e) => e.path === ep) || { method: "GET" };
  let body;
  if (meta.method === "POST") {
    try { body = JSON.stringify(JSON.parse(epBody.value)); } catch { $("testerOut").textContent = "Invalid JSON request body."; $("testerOut").classList.remove("hidden"); return; }
  }
  $("sendBtn").disabled = true;
  const started = performance.now();
  try {
    const res = await fetch(serverSel.value + "/" + ep, {
      method: meta.method,
      cache: "no-store",
      headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json", "Idempotency-Key": (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())) } : {}) },
      ...(body ? { body } : {}),
    });
    const json = await res.json();
    $("testerMeta").textContent = "HTTP " + res.status + " · " + Math.round(performance.now() - started) + " ms · " + (res.headers.get("X-Request-Id") || json.requestId || "");
    $("testerOut").textContent = JSON.stringify(json, null, 2);
    $("testerOut").classList.remove("hidden");
  } catch {
    $("testerMeta").textContent = "Request failed (network or Origin restriction).";
  } finally {
    $("sendBtn").disabled = false;
  }
};
</script>
</body>
</html>`;
}
