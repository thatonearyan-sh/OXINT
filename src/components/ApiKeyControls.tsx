"use client";

import { useState } from "react";
import { OFFER_CATALOG, type OfferId } from "@/lib/offers";
import type { latestDelivery } from "@/lib/api-webhooks";
import type { usageView } from "@/lib/api-usage";

type Usage = Awaited<ReturnType<typeof usageView>> & { latestDelivery: Awaited<ReturnType<typeof latestDelivery>> };
type Item = { id: string; allowedOffers: OfferId[]; editableOffers?: OfferId[]; allowedOrigins?: string[]; allowedIps?: string[]; monthlySpendLimitUsd?: number | null; webhookUrl?: string | null };
const list = (s: string) => s.split(/[\n,]/).map(x => x.trim()).filter(Boolean);

function KeyUsage({ id }: { id: string }) {
  const [data,setData] = useState<Usage | null>(null);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState("");
  async function load(cursor?: string) {
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams({ apiKeyId: id, limit: "15" });
      if (cursor) params.set("cursor", cursor);
      const res = await fetch("/api/keys/usage?" + params, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const next: Usage = await res.json();
      setData(prev => cursor && prev ? { ...next, records: [...prev.records, ...next.records] } : next);
    } catch { setError("Could not load key usage."); } finally { setLoading(false); }
  }
  return <details className="dev-detail" onToggle={e => { if (e.currentTarget.open && !data && !loading) void load(); }}>
    <summary>Usage, cost and webhook delivery</summary><p>Recorded attempts in the last 30 days. Some details may be unavailable for older activity.</p>
    {loading && <p role="status">Loading usage…</p>}{error && <p role="alert">{error}</p>}
    {data && <><section aria-label="Webhook delivery status"><strong>Latest webhook</strong>
      {data.latestDelivery ? <p>{data.latestDelivery.state} · {data.latestDelivery.attempts} attempts · <code>{data.latestDelivery.eventId}</code>
      {data.latestDelivery.nextEligibleAt && <> · eligible {new Date(data.latestDelivery.nextEligibleAt).toLocaleString()}</>}</p> : <p>No queued or recently completed delivery.</p>}</section><dl className="dev-metrics">{Object.entries({
      "Recorded calls": data.stats.totalCalls, "Total billed": "$" + data.stats.totalBilledUsd.toFixed(6),
      "Average per call": "$" + data.stats.avgSpendPerCall.toFixed(6), "Cache hit rate": (data.stats.cacheHitRate * 100).toFixed(1) + "%",
    }).map(([title,v]) => <div key={title}><dt>{title}</dt><dd>{v}</dd></div>)}</dl>
      {data.stats.topActions.length > 0 && <p>Top actions · {data.stats.topActions.map(g => g.endpoint + "/" + g.action + " (" + g.calls + ")").join(", ")}</p>}
      {!data.records.length ? <p>No calls recorded in this period.</p> :
      <ul>{data.records.map(r => <li key={r.requestId}><strong>{r.queryDisplay}</strong> · HTTP {r.status} · {r.durationMs} ms · ${r.billedCostUsd.toFixed(6)}{r.replayed ? " · replay" : ""}<br/><small>{new Date(r.createdAt).toLocaleString()} · {r.requestId}</small></li>)}</ul>}
      {data.nextCursor && <button className="paper-btn" disabled={loading} onClick={() => void load(data.nextCursor!)}>Load more</button>}
    </>}<button className="paper-btn" disabled={loading} onClick={() => void load()}>Refresh usage</button>
  </details>;
}

export function ApiKeyControls({ item, entitled, busy, save }: { item: Item; entitled: Set<OfferId>; busy: boolean; save: (patch: Record<string, unknown>, message: string) => Promise<void> }) {
  const [ips,setIps] = useState((item.allowedIps ?? []).join("\n"));
  const [origins,setOrigins] = useState((item.allowedOrigins ?? []).join("\n"));
  const [cap,setCap] = useState(item.monthlySpendLimitUsd?.toString() ?? "");
  const [url,setUrl] = useState(item.webhookUrl ?? "");
  const [scopes,setScopes] = useState(item.allowedOffers);
  return <div className="dev-key-controls">
    <details className="dev-detail"><summary>Access and delivery settings</summary>
      <form className="dev-fields" onSubmit={e => {
        e.preventDefault();
        if (item.webhookUrl && url.trim() !== item.webhookUrl && !window.confirm("Replace or remove this webhook and cancel pending deliveries to it?")) return;
        void save({ ...(scopes !== item.allowedOffers ? { allowedOffers: scopes } : {}), allowedIps: list(ips), allowedOrigins: list(origins),
          monthlySpendLimitUsd: cap.trim() ? Number(cap) : null, ...(url.trim() !== (item.webhookUrl ?? "") ? { webhookUrl: url.trim() || null } : {}) }, "Key settings saved.");
      }}>
      <fieldset disabled={busy}><legend>Service scopes</legend><div className="dev-scopes">{OFFER_CATALOG.map(o =>
        <label key={o.id}><input type="checkbox" checked={scopes.includes(o.id)} disabled={!entitled.has(o.id) || (item.editableOffers && !item.editableOffers.includes(o.id))} onChange={e => setScopes(prev => e.target.checked ? [...prev,o.id] : prev.filter(s => s !== o.id))}/>{o.label}</label>)}</div></fieldset>
      <label>Allowed IP addresses or CIDRs<textarea value={ips} onChange={e => setIps(e.target.value)} rows={2}/></label>
      <label>Allowed web origins<textarea value={origins} onChange={e => setOrigins(e.target.value)} rows={2}/></label>
      <small>One entry per line. An empty list allows any source. Restricted origins require an Origin or matching Referer header.</small>
      <label>Monthly spend limit in USD<input type="number" min="0" max="10000000" step="0.000001" value={cap} onChange={e => setCap(e.target.value)} placeholder="No limit"/></label>
      <label>HTTPS webhook URL<input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.org/events"/></label>
      <div className="dev-actions"><button className="pine-submit-btn" disabled={busy}>Save settings</button>
      {item.webhookUrl && <button type="button" className="paper-btn" disabled={busy} onClick={() => {
        if (window.confirm("Rotate the signing secret and cancel pending deliveries signed with the previous secret?")) void save({ rotateWebhookSecret: true }, "Webhook signing secret rotated.");
      }}>Rotate webhook secret</button>}</div></form>
    </details>
    <details className="dev-detail"><summary>cURL test command</summary><p>Set OXINT_KEY to your own full secret. To use the dedicated domain, set OXINT_API_BASE to https://api.oxint.in/v1.</p><pre>{'curl "${OXINT_API_BASE:-https://oxint.vercel.app/api/v1}/account" -H "Authorization: Bearer $OXINT_KEY"'}</pre></details>
    <KeyUsage id={item.id}/>
  </div>;
}
