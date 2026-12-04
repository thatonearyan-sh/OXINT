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
  :root {
    --paper: #FAF6EE; --ivory: #FFFCF5; --slate: #233440; --pine: #2E443D;
    --mist: #A9C9D5; --ink: #1C2730; --muted: #5C6B77; --border: #E2DACB;
    --warn: #8B4A1B; --warn-bg: #FDF3E7; --danger: #8C3027; --danger-bg: #FDECEB;
    --ok: #21513F; --ok-bg: #EAF5F0;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  .hero { background: var(--slate); color: var(--ivory); padding: 28px 20px; border-bottom: 1px solid rgba(255,255,255,0.12); }
  .wrap { max-width: 1020px; margin: 0 auto; padding: 0 16px; }
  .hero h1 { margin: 0 0 6px; font-size: 26px; font-weight: 600; }
  .hero p { margin: 0; color: rgba(255,252,245,0.8); font-size: 14px; }
  main { padding: 22px 0 48px; display: grid; gap: 18px; }
  .card { background: var(--ivory); border: 1px solid var(--border); border-radius: 12px; padding: 18px; display: grid; gap: 14px; }
  .card h2 { margin: 0; font-size: 18px; font-weight: 600; color: var(--slate); }
  .row { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
  label { display: grid; gap: 5px; font-size: 12px; font-weight: 700; color: var(--slate); }
  input, select, textarea { width: 100%; padding: 9px 11px; border: 1px solid var(--border); border-radius: 8px; background: #fff; font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--ink); }
  .btns { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  button { cursor: pointer; border-radius: 8px; padding: 9px 14px; font: 600 13px/1.2 inherit; border: 1px solid var(--border); background: var(--paper); color: var(--ink); }
  button.primary { background: var(--pine); border-color: var(--pine); color: #fff; }
  button:disabled { opacity: 0.6; cursor: wait; }
  .pill { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 3px 10px; font: 700 11px/1.3 ui-monospace, monospace; text-transform: uppercase; }
  .pill.active { background: var(--ok-bg); color: var(--ok); }
  .pill.warn { background: var(--warn-bg); color: var(--warn); }
  .pill.danger { background: var(--danger-bg); color: var(--danger); }
  .pill.muted { background: #EEEAE2; color: var(--slate); }
  .stats { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
  .stat { background: var(--paper); border: 1px solid var(--border); border-radius: 9px; padding: 10px 12px; }
  .stat dt { font-size: 11px; color: var(--muted); text-transform: uppercase; font-weight: 700; }
  .stat dd { margin: 4px 0 0; font: 700 15px/1.3 ui-monospace, monospace; word-break: break-word; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { background: var(--paper); border: 1px solid var(--border); border-radius: 6px; padding: 3px 8px; font: 600 11px/1.4 ui-monospace, monospace; }
  pre { margin: 0; background: #18232C; color: #F5F2EA; padding: 13px; border-radius: 8px; overflow: auto; font: 12px/1.5 ui-monospace, Menlo, monospace; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--border); }
  th { font-size: 11px; text-transform: uppercase; color: var(--muted); }
  .note { font-size: 12px; color: var(--muted); margin: 0; }
  .alert { padding: 11px 13px; border-radius: 9px; font-size: 13px; font-weight: 600; border: 1px solid var(--border); }
  .hidden { display: none; }
</style>
</head>
<body>
<header class="hero"><div class="wrap">
  <h1>${escapeHtml(titleText)}</h1>
  <p>Self-contained buyer console &amp; API documentation. Runs directly in your browser against your personal OXINT API key.</p>
</div></header>
<main class="wrap">
  <section class="card">
    <h2>1. My Key Status, Balance &amp; Quota</h2>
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
    <div id="statusAlert" class="alert hidden"></div>
    <div id="statusSummary" class="hidden" style="display:grid;gap:14px;">
      <div class="btns" id="statusHeader"></div>
      <dl class="stats" id="kpiGrid"></dl>
      <div><strong style="font-size:12px;">Enabled Scopes</strong><div class="chips" id="scopeChips" style="margin-top:6px;"></div></div>
      <div><strong style="font-size:12px;">Rate Guard Windows (Remaining / Limit)</strong><div class="chips" id="rateChips" style="margin-top:6px;"></div></div>
      <div>
        <strong style="font-size:12px;">Recent 30-Day Requests</strong>
        <div style="overflow:auto;margin-top:6px;"><table id="usageTable"><thead><tr><th>Action</th><th>Status</th><th>Cost</th><th>Duration</th><th>Time</th></tr></thead><tbody></tbody></table></div>
      </div>
    </div>
  </section>

  <section class="card">
    <h2>2. Interactive Endpoint Tester</h2>
    <div class="row">
      <label>Endpoint<select id="epSelect"></select></label>
      <label>Mode / Preset Action<span class="note" style="font-weight:400;">Edit JSON below before sending</span></label>
    </div>
    <label id="bodyWrap">Request JSON<textarea id="epBody" rows="5" spellcheck="false"></textarea></label>
    <div class="btns">
      <button id="sendBtn" class="primary" type="button">Send Live Request</button>
      <span id="testerMeta" class="note"></span>
    </div>
    <pre id="testerOut" class="hidden"></pre>
  </section>

  <section class="card">
    <h2>3. Code Examples &amp; Endpoints</h2>
    <div class="btns" id="langTabs"></div>
    <pre id="codeBlock"></pre>
    <div class="btns">
      <button id="copyCodeBtn" type="button">Copy Snippet</button>
      <span id="copyNote" class="note"></span>
    </div>
    <div id="endpointDocs" style="display:grid;gap:8px;margin-top:4px;"></div>
    <p class="note">Pass your key via header <code>Authorization: Bearer YOUR_KEY</code> or <code>x-api-key: YOUR_KEY</code>. Include <code>Idempotency-Key</code> (random UUID per logical operation) on billable POSTs so retries never double-charge.</p>
  </section>
</main>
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
  box.style.cssText = "padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--paper);";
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
