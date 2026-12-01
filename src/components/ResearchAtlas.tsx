"use client";

import { RESEARCH_CATEGORIES, type ResearchCategory } from "@/lib/brand";
import { SearchIcon } from "./Icons";

interface ResearchAtlasProps {
  onSelectCategory: (cat: ResearchCategory) => void;
  onQuickSample: (query: string, mode: "smart" | "exact" | "raw", batch?: boolean) => void;
}

export function ResearchAtlas({ onSelectCategory, onQuickSample }: ResearchAtlasProps) {
  return (
    <div className="paper-scope" style={{ display: "grid", gap: "1.4rem", marginBlockStart: "0.75rem" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1rem",
          flexWrap: "wrap",
        }}
      >
        <h2 style={{ margin: 0, fontSize: "clamp(1.25rem, 2.2vw, 1.55rem)", fontWeight: 500 }}>
          Examples
        </h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
          <button
            type="button"
            className="paper-btn"
            style={{ fontSize: "0.78rem", padding: "0.35rem 0.72rem" }}
            onClick={() => onQuickSample("example@gmail.com", "smart", false)}
          >
            <SearchIcon width={13} height={13} />
            <span>example@gmail.com</span>
          </button>
          <button
            type="button"
            className="paper-btn"
            style={{ fontSize: "0.78rem", padding: "0.35rem 0.72rem" }}
            onClick={() => onQuickSample("example@", "raw", false)}
          >
            <span>example@</span>
          </button>
          <button
            type="button"
            className="paper-btn"
            style={{ fontSize: "0.78rem", padding: "0.35rem 0.72rem" }}
            onClick={() => onQuickSample("@gmail.com", "raw", false)}
          >
            <span>@gmail.com</span>
          </button>
        </div>
      </div>

      <div className="atlas-showcase">
        <div style={{ display: "grid", gap: "1rem" }}>
          <section className="lenses-grid" aria-label="Preset queries">
            {RESEARCH_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className="lens-card"
                onClick={() => onSelectCategory(cat)}
              >
                <img src={cat.image} alt={cat.alt} className="lens-thumb" loading="lazy" />
                <div
                  style={{
                    padding: "1rem 1.1rem",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    gap: "0.35rem",
                  }}
                >
                  <strong style={{ fontSize: "0.96rem", fontWeight: 600, color: "var(--slate)" }}>
                    {cat.title}
                  </strong>
                  <span className="font-mono" style={{ fontSize: "0.76rem", color: "var(--pine)" }}>
                    {cat.description}
                  </span>
                </div>
              </button>
            ))}
          </section>

          <img
            src="/assets/elements/ocean-tool-chart-scale-divider.svg"
            alt=""
            aria-hidden="true"
            className="hide-mobile"
            style={{ inlineSize: "100%", blockSize: "auto", maxBlockSize: "14px", opacity: 0.55 }}
          />
        </div>

        <aside className="atlas-figure hide-mobile">
          <img
            src="/assets/elements/ocean-tool-field-researcher-reading-map.webp"
            alt="Field researcher holding paper chart and dossier"
            loading="lazy"
            style={{
              inlineSize: "100%",
              maxInlineSize: "290px",
              blockSize: "auto",
              borderRadius: "0.65rem",
              objectFit: "cover",
            }}
          />
          <div
            style={{
              marginBlockStart: "0.7rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
              inlineSize: "100%",
              maxInlineSize: "290px",
            }}
          >
            <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--slate-muted)" }}>
              AND: <strong style={{ color: "var(--slate)" }}>Name IP</strong> · OR: multi-line
            </span>
            <img
              src="/assets/elements/ocean-tool-brass-pocket-compass.webp"
              alt="Brass pocket compass"
              loading="lazy"
              width={28}
              height={28}
              style={{ borderRadius: "999px", objectFit: "cover", border: "1px solid var(--border-paper)" }}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
