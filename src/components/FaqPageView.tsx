"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CONTACT, MAIN_FAQS } from "@/lib/seo";
import { SearchIcon } from "./Icons";
import { SmoothFaqAccordion } from "./SmoothFaqAccordion";

export function FaqPageView() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(MAIN_FAQS.map((f) => f.category)))],
    []
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MAIN_FAQS.filter((item) => {
      if (category !== "All" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [query, category]);

  return (
    <section className="paper-scope" style={{ padding: "2.4rem max(1rem, 3%) 4rem" }}>
      <div style={{ maxInlineSize: "980px", marginInline: "auto", display: "grid", gap: "1.6rem" }}>
        <div style={{ display: "grid", gap: "0.5rem" }}>
          <span className="font-mono" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--pine)", textTransform: "uppercase" }}>
            OXINT Help &amp; FAQ
          </span>
          <h1 style={{ margin: 0, fontSize: "clamp(1.85rem, 3.8vw, 2.65rem)", fontWeight: 500, letterSpacing: "-0.02em" }}>
            Frequently Asked Questions
          </h1>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.96rem", lineHeight: 1.55, maxInlineSize: "68ch" }}>
            Clear answers on daily free limits (5/day), search billing ($10 = 750 searches), Weekly–Lifetime passes ($14–$69), Developer REST API limits, OxaPay crypto payments, and account recovery.
          </p>
        </div>

        {/* Search & Category Chips */}
        <div className="ivory-card" style={{ padding: "1.1rem 1.2rem", display: "grid", gap: "0.85rem" }}>
          <div style={{ position: "relative" }}>
            <SearchIcon
              width={15}
              height={15}
              style={{ position: "absolute", insetInlineStart: "0.75rem", insetBlockStart: "50%", transform: "translateY(-50%)", color: "var(--slate-subtle)" }}
            />
            <input
              type="search"
              className="ivory-input"
              style={{ paddingInlineStart: "2.2rem" }}
              placeholder="Search questions (e.g. OxaPay, refund, API 429, Lifetime, PAN, passcode)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={category === cat ? "pine-submit-btn" : "paper-btn"}
                style={{ fontSize: "0.76rem", padding: "0.3rem 0.68rem" }}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Single-open smooth animated accordion (SSR HTML kept intact for Google indexing) */}
        <div>
          {filtered.length === 0 ? (
            <div className="ivory-card" style={{ padding: "1.5rem", textAlign: "center", color: "var(--slate-muted)" }}>
              No matching FAQ items found. Contact{" "}
              <a href={`mailto:${CONTACT.support}`} style={{ color: "var(--pine)", fontWeight: 600 }}>
                {CONTACT.support}
              </a>{" "}
              or{" "}
              <a href={CONTACT.telegramUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--pine)", fontWeight: 600 }}>
                {CONTACT.telegramLabel}
              </a>
              .
            </div>
          ) : (
            <SmoothFaqAccordion items={filtered} defaultOpenIndex={0} />
          )}
        </div>

        {/* Direct Help CTA */}
        <div
          className="slate-scope"
          style={{
            backgroundColor: "var(--slate)",
            color: "var(--ivory)",
            padding: "1.5rem",
            borderRadius: "0.95rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "1rem",
          }}
        >
          <div style={{ display: "grid", gap: "0.3rem" }}>
            <strong style={{ fontSize: "1.15rem", fontWeight: 500 }}>Still have a question or custom reseller inquiry?</strong>
            <span style={{ fontSize: "0.84rem", color: "rgba(255,252,245,0.78)" }}>
              Reach support directly via <code className="font-mono">{CONTACT.support}</code>, partnerships at <code className="font-mono">{CONTACT.partner}</code>, or Telegram{" "}
              <a href={CONTACT.telegramUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--mist)", fontWeight: 600 }}>
                {CONTACT.telegramLabel}
              </a>.
            </span>
          </div>
          <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
            <Link href="/pricing" className="slate-btn" style={{ textDecoration: "none", backgroundColor: "var(--mist)", color: "var(--slate)", fontWeight: 700 }}>
              View Pricing &amp; Passes
            </Link>
            <a href={CONTACT.telegramUrl} target="_blank" rel="noopener noreferrer" className="slate-btn" style={{ textDecoration: "none" }}>
              Chat on Telegram ↗
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
