"use client";

import Link from "next/link";
import { creditsToApproxSearches, type OfferId } from "@/lib/offers";

interface QuickToolsLaunchpadProps {
  role: "anon" | "root" | "std" | "key";
  allowedOffers: OfferId[];
  creditsUsd: number | null;
  dailyFreeRemaining: number | null;
  dailyFreeLimit: number | null;
}

const TOOL_CARDS: {
  id: string;
  title: string;
  desc: string;
  tag: string;
  requiredOffer: OfferId;
}[] = [
  { id: "pan", title: "PAN Decoder", desc: "Holder class, 4th-char taxonomy & batch check", tag: "Instant", requiredOffer: "pan_decoder" },
  { id: "ifsc", title: "IFSC & SWIFT", desc: "RBI branch, MICR, NEFT/RTGS & bank lookup", tag: "India", requiredOffer: "bank_post" },
  { id: "pincode", title: "India Pincode", desc: "Post office branches, district STD & zone", tag: "India", requiredOffer: "bank_post" },
  { id: "ip", title: "IP Geo & ASN", desc: "City/country coords, ISP org & ASN routing", tag: "Infra", requiredOffer: "ip_leak" },
  { id: "domain", title: "Domain DNS & RDAP", desc: "A/MX/NS/TXT DNS + registrar & expiry", tag: "Infra", requiredOffer: "domain_dns" },
  { id: "ssl", title: "SSL Certificate", desc: "Certificate issuer, names and expiry", tag: "Infra", requiredOffer: "domain_dns" },
  { id: "address", title: "Address Generator", desc: "Country → State → City synthetic persona", tag: "7 countries", requiredOffer: "address_gen" },
];

export function QuickToolsLaunchpad({
  role,
  allowedOffers,
  creditsUsd,
  dailyFreeRemaining,
  dailyFreeLimit,
}: QuickToolsLaunchpadProps) {
  const allowSet = new Set(allowedOffers);
  const approxSearches = creditsUsd !== null ? creditsToApproxSearches(creditsUsd) : null;

  return (
    <section className="field-workspace-tools" style={{ display: "grid", gap: "1rem", marginBlockEnd: "2.25rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "0.6rem" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "clamp(1.3rem, 2.3vw, 1.65rem)", fontWeight: 500 }}>
            Tools &amp; Utilities
          </h2>
          <span style={{ fontSize: "0.84rem", color: "var(--slate-muted)" }}>
            Tools for identifiers, networks and test data
          </span>
        </div>
        <Link href="/tools" className="paper-btn" style={{ textDecoration: "none", fontSize: "0.8rem" }}>
          Explore tools →
        </Link>
      </div>

      <div className="quick-tools-grid">
        {TOOL_CARDS.map((card) => {
          const unlocked = role !== "key" || allowSet.has(card.requiredOffer);
          return (
            <Link
              key={card.id}
              href={unlocked ? `/tools?tool=${card.id}` : "/pricing"}
              className="ivory-card"
              style={{
                padding: "0.78rem 0.85rem",
                textDecoration: "none",
                color: "inherit",
                display: "grid",
                gap: "0.28rem",
                opacity: unlocked ? 1 : 0.72,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.35rem" }}>
                <strong style={{ fontSize: "0.86rem", color: "var(--slate)" }}>{card.title}</strong>
                <span
                  className="font-mono"
                  style={{
                    fontSize: "0.62rem",
                    fontWeight: 700,
                    padding: "0.08rem 0.36rem",
                    borderRadius: "999px",
                    backgroundColor: unlocked ? "rgba(46, 68, 61, 0.12)" : "rgba(35, 52, 64, 0.1)",
                    color: unlocked ? "var(--pine)" : "var(--slate)",
                    flexShrink: 0,
                  }}
                >
                  {unlocked ? card.tag : "Pro"}
                </span>
              </div>
              <span style={{ fontSize: "0.73rem", color: "var(--slate-muted)", lineHeight: 1.35 }}>
                {card.desc}
              </span>
            </Link>
          );
        })}
      </div>

      {role === "key" && (
        <div
          className="slate-scope"
          style={{
            backgroundColor: "var(--slate)",
            color: "var(--ivory)",
            padding: "1rem 1.25rem",
            borderRadius: "0.85rem",
            border: "1px solid var(--border-slate)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.85rem",
          }}
        >
          <div style={{ display: "grid", gap: "0.2rem" }}>
            <div className="font-mono" style={{ fontSize: "0.74rem", color: "var(--mist)" }}>
              {dailyFreeRemaining !== null && dailyFreeLimit !== null
                ? `FREE TODAY: ${dailyFreeRemaining}/${dailyFreeLimit}`
                : "ACTIVE PLAN"}{" "}
              {creditsUsd !== null ? `· BALANCE: $${creditsUsd.toFixed(2)} (~${approxSearches} lookups)` : ""}
            </div>
            <div style={{ fontSize: "0.88rem", color: "rgba(255,252,245,0.88)" }}>
              Unlock <strong>Batch 25x</strong>, <strong>CSV/creds.txt Exports</strong>, Unlimited Time Passes ($14–$69) or <strong>Developer API Keys</strong>.
            </div>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <Link
              href="/pricing"
              className="slate-btn"
              style={{ textDecoration: "none", backgroundColor: "var(--mist)", color: "var(--slate)", fontWeight: 700 }}
            >
              Plans &amp; Passes
            </Link>
            <Link href="/checkout?kind=topup&amount=15" className="slate-btn" style={{ textDecoration: "none" }}>
              Top Up (+10%)
            </Link>
            <Link href="/api-access" className="slate-btn" style={{ textDecoration: "none" }}>
              API Studio
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
