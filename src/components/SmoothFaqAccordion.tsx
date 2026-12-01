"use client";

import { useEffect, useState } from "react";
import { ChevronDownIcon } from "./Icons";

export interface FaqAccordionItem {
  question: string;
  answer: string;
  category?: string;
}

interface SmoothFaqAccordionProps {
  items: FaqAccordionItem[];
  defaultOpenIndex?: number | null;
  compact?: boolean;
}

export function SmoothFaqAccordion({
  items,
  defaultOpenIndex = 0,
  compact = false,
}: SmoothFaqAccordionProps) {
  const [openIdx, setOpenIdx] = useState<number | null>(
    items.length > 0 ? defaultOpenIndex : null
  );

  // When search/filter changes the item list, open the first matching question cleanly
  const firstQuestion = items[0]?.question ?? "";
  useEffect(() => {
    setOpenIdx(items.length > 0 ? defaultOpenIndex : null);
  }, [items.length, firstQuestion, defaultOpenIndex]);

  return (
    <div style={{ display: "grid", gap: compact ? "0.45rem" : "0.65rem" }}>
      {items.map((item, idx) => {
        const isOpen = openIdx === idx;
        return (
          <article
            key={item.question}
            className={compact ? "faq-acc-compact-item" : "ivory-card faq-acc-card"}
            data-open={isOpen ? "true" : "false"}
            style={
              compact
                ? {
                    borderTop: idx === 0 ? "1px solid var(--border-paper)" : undefined,
                    borderBottom: "1px solid var(--border-paper)",
                    paddingBlock: "0.7rem",
                  }
                : { padding: "0.9rem 1.15rem" }
            }
          >
            <button
              type="button"
              className="faq-summary"
              aria-expanded={isOpen}
              onClick={() => setOpenIdx((prev) => (prev === idx ? null : idx))}
              style={{
                inlineSize: "100%",
                background: "transparent",
                border: 0,
                padding: 0,
                textAlign: "left",
                font: "inherit",
              }}
            >
              <span className="faq-summary-left">
                {item.category && (
                  <span
                    className="font-mono"
                    style={{
                      fontSize: "0.67rem",
                      color: "var(--pine)",
                      fontWeight: 700,
                      textTransform: "uppercase",
                    }}
                  >
                    {item.category}
                  </span>
                )}
                <span
                  style={{
                    fontWeight: 600,
                    fontSize: compact ? "0.93rem" : "0.97rem",
                    color: isOpen ? "var(--pine)" : "var(--slate)",
                    lineHeight: 1.38,
                    transition: "color 0.2s ease",
                  }}
                >
                  {item.question}
                </span>
              </span>
              <span className="faq-summary-right">
                <ChevronDownIcon
                  width={16}
                  height={16}
                  className="faq-chevron"
                  style={{
                    transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
                    transition: "transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                />
              </span>
            </button>

            <div className="faq-acc-body" data-open={isOpen ? "true" : "false"} aria-hidden={!isOpen}>
              <div className="faq-acc-inner">
                <p
                  style={{
                    margin: "0.68rem 0 0",
                    color: "var(--slate-muted)",
                    fontSize: compact ? "0.87rem" : "0.9rem",
                    lineHeight: 1.65,
                  }}
                >
                  {item.answer}
                </p>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
