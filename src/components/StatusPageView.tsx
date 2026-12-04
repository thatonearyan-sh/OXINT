"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CONTACT } from "@/lib/seo";

interface HealthState {
  ok: boolean;
  service: string;
  checkedAt: string;
  dbHealthy: boolean;
  dbPingMs: number | null;
  oxapayConfigured: boolean;
  emailConfigured: boolean;
  turnstileConfigured: boolean;
  apiRateLimits: {
    perSecond: number;
    perMinute: number;
    perHour: number;
    perDay: number;
  };
}

export function StatusPageView({ initialHealth }: { initialHealth: HealthState | null }) {
  const [health, setHealth] = useState<HealthState | null>(initialHealth);
  const [refreshing, setRefreshing] = useState(false);
  const [roundTripMs, setRoundTripMs] = useState<number | null>(null);
  const [refreshError, setRefreshError] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setRefreshError(false);
    const started = performance.now();
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (res.ok) {
        setHealth((await res.json()) as HealthState);
        setRoundTripMs(Math.round(performance.now() - started));
      } else { setRefreshError(true); }
    } catch {
      setRefreshError(true);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!health) void refresh();
  }, [health, refresh]);

  // This check does not test searches, payments or email delivery end to end.
  const rows = health
    ? [
        { name: "Account & saved activity", state: health.dbHealthy ? "AVAILABLE" : "UNAVAILABLE", detail: health.dbHealthy ? "Account connection checked" : "Account connection unavailable" },
        { name: "Search & tools", state: "NOT CHECKED", detail: "Search availability is not checked here" },
        { name: "Crypto checkout", state: health.oxapayConfigured ? "NOT CHECKED" : "UNAVAILABLE", detail: health.oxapayConfigured ? "Payment availability is not checked here" : "Crypto checkout is temporarily unavailable" },
        { name: "Email receipts & recovery", state: health.emailConfigured ? "NOT CHECKED" : "UNAVAILABLE", detail: health.emailConfigured ? "Email delivery is not checked here" : "Email delivery is temporarily unavailable; contact support for help" },
        { name: "Developer API", state: "NOT CHECKED", detail: `Request limits: ${health.apiRateLimits.perSecond}/s · ${health.apiRateLimits.perMinute}/m · ${health.apiRateLimits.perHour}/h · ${health.apiRateLimits.perDay.toLocaleString()}/24h` },
      ]
    : [];

  return (
    <section className="paper-scope" style={{ padding: "2.4rem max(1rem, 3%) 4rem" }}>
      <div style={{ maxInlineSize: "880px", marginInline: "auto", display: "grid", gap: "1.4rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
          <div>
            <span className="font-mono" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--pine)", textTransform: "uppercase" }}>
              LAST CHECKED · {health?.checkedAt ? new Date(health.checkedAt).toLocaleTimeString() : "..."}
            </span>
            <h1 style={{ margin: "0.2rem 0 0", fontSize: "clamp(1.7rem, 3.5vw, 2.3rem)", fontWeight: 500 }}>
              OXINT Service Status
            </h1>
          </div>
          <button type="button" className="paper-btn" disabled={refreshing} onClick={() => void refresh()}>
            {refreshing ? "Checking..." : "Check again"}
          </button>
        </div>

        <div className="ivory-card" style={{ padding: "1.25rem 1.4rem", display: "grid", gap: "0.7rem" }}>
          {refreshError && <p role="alert">The latest check failed. Previously displayed information may be out of date.</p>}
          <p style={{margin:0,fontSize:"0.84rem"}}>This page checks the database connection and configuration, not end-to-end search, payments or email. {roundTripMs !== null && <>This browser’s latest health-check round trip: <strong>{roundTripMs} ms</strong>{health?.dbPingMs != null && <> · database check: <strong>{health.dbPingMs} ms</strong></>}.</>}</p>
          <p style={{margin:0,fontSize:"0.84rem"}}>Historical uptime is not available until independent monitoring has collected enough checks.</p>
          {!health && <p role="status">Status information is unavailable. Please try again.</p>}
          {rows.map((r) => (
            <div
              key={r.name}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.5rem",
                padding: "0.72rem 0.9rem",
                borderRadius: "0.6rem",
                backgroundColor: "var(--paper)",
                border: "1px solid var(--border-paper)",
              }}
            >
              <div>
                <strong style={{ fontSize: "0.94rem", display: "block" }}>{r.name}</strong>
                <span className="font-mono" style={{ fontSize: "0.75rem", color: "var(--slate-muted)" }}>{r.detail}</span>
              </div>
              <span
                className="font-mono"
                style={{
                  fontSize: "0.72rem",
                  fontWeight: 700,
                  padding: "0.18rem 0.55rem",
                  borderRadius: "999px",
                  backgroundColor: r.state === "AVAILABLE" ? "rgba(46, 68, 61, 0.14)" : "rgba(35, 52, 64, 0.1)",
                  color: r.state === "AVAILABLE" ? "var(--pine)" : "var(--slate)",
                }}
              >
                {r.state}
              </span>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", fontSize: "0.84rem", color: "var(--slate-muted)" }}>
          <span>
            Support: <a href={`mailto:${CONTACT.support}`} style={{ color: "var(--pine)", fontWeight: 600 }}>{CONTACT.support}</a> · Direct Telegram:{" "}
            <a href={CONTACT.telegramUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--pine)", fontWeight: 600 }}>{CONTACT.telegramLabel}</a>
          </span>
          <Link href="/api-docs" className="paper-btn" style={{ textDecoration: "none", fontSize: "0.8rem" }}>
            API Docs →
          </Link>
        </div>
      </div>
    </section>
  );
}
