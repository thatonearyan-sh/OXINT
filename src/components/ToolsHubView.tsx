"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { OfferId } from "@/lib/offers";
import { SEO_TOOL_PAGES } from "@/lib/seo";
import { PanAnalyzerView } from "./PanAnalyzerView";

interface ToolsHubViewProps {
  authenticated: boolean;
  authRequired: boolean;
  role: "anon" | "root" | "std" | "key";
  allowedOffers: OfferId[];
  initialTool?: string;
}

export function ToolsHubView({
  authenticated,
  authRequired,
  role,
  allowedOffers,
  initialTool,
}: ToolsHubViewProps) {
  const router = useRouter();
  const isLocked = authRequired && !authenticated;

  return (
    <section className="paper-scope" style={{ padding: "2rem max(1rem, 3%) 4rem" }}>
      <div style={{ maxInlineSize: "1260px", marginInline: "auto", display: "grid", gap: "1.5rem" }}>
        {isLocked ? (
          <div style={{ display: "grid", gap: "1.15rem" }}>
            <div className="ivory-card" style={{ padding: "1.25rem 1.35rem", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.9rem" }}>
              <div style={{ display: "grid", gap: "0.25rem", maxInlineSize: "62ch" }}>
                <h1 style={{ margin: 0, fontSize: "clamp(1.4rem, 3vw, 1.95rem)", fontWeight: 500 }}>Intelligence Tools Suite</h1>
                <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.86rem", lineHeight: 1.5 }}>
                  Sign in or create a free account (5 searches/day) to run all 6 utilities live.
                </p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <Link href="/?next=/tools" prefetch={false} className="pine-submit-btn" style={{ textDecoration: "none", fontSize: "0.84rem" }}>
                  Sign In →
                </Link>
                <Link href="/?signup=1&next=/tools" prefetch={false} className="paper-btn" style={{ textDecoration: "none", fontSize: "0.84rem" }}>
                  Free Account (5/day)
                </Link>
                <Link href="/pricing" className="paper-btn" style={{ textDecoration: "none", fontSize: "0.84rem" }}>
                  Plans
                </Link>
              </div>
            </div>

            <div className="tools-selector-grid">
              {SEO_TOOL_PAGES.map((tool) => (
                <Link
                  key={tool.slug}
                  href={`/tools/${tool.slug}`}
                  className="ivory-card tool-selector-card"
                  style={{ textDecoration: "none", color: "inherit", minWidth: 0 }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start", gap: "0.3rem", minWidth: 0 }}>
                    <strong style={{ fontSize: "0.88rem", color: "var(--slate)", minWidth: 0, overflowWrap: "anywhere" }}>{tool.h1}</strong>
                    <span className="font-mono" style={{ fontSize: "0.6rem", fontWeight: 700, padding: "0.08rem 0.38rem", borderRadius: "999px", backgroundColor: "rgba(46, 68, 61, 0.12)", color: "var(--pine)", flexShrink: 0 }}>
                      {tool.badge}
                    </span>
                  </div>
                  <span style={{ fontSize: "0.74rem", color: "var(--slate-muted)", lineHeight: 1.4, minWidth: 0 }}>
                    {tool.subtitle}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        ) : (
          <PanAnalyzerView
            initialTool={initialTool}
            allowedOffers={role === "key" ? allowedOffers : undefined}
            onCrossCheckArchive={(targetQuery, preferredMode) => {
              const mode = preferredMode ?? "smart";
              router.push(`/?q=${encodeURIComponent(targetQuery)}&mode=${encodeURIComponent(mode)}&tab=lookup`);
            }}
          />
        )}
      </div>
    </section>
  );
}
