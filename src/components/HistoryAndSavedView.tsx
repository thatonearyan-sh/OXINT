"use client";

import { useMemo, useState } from "react";
import type { SearchApiResponse } from "@/lib/types";
import type { SavedRecordItem } from "./ResultsWorkspace";
import { BookmarkIcon, CloseIcon, CopyIcon, DownloadIcon, HistoryIcon, SearchIcon } from "./Icons";

export interface HistoryEntry {
  id: string;
  queryDisplay: string;
  rawQuery: string | string[];
  limit: number;
  mode: "smart" | "exact" | "raw";
  createdAt: string;
  totalDatabases: number;
  totalResults: number;
  response: SearchApiResponse;
}

interface HistoryAndSavedViewProps {
  mode: "history" | "saved";
  history: HistoryEntry[];
  savedRecords: (SavedRecordItem & { note?: string })[];
  onRestoreHistory: (entry: HistoryEntry) => void;
  onRerunHistory: (entry: HistoryEntry) => void;
  onClearHistory: () => void;
  onRemoveSaved: (id: string) => void;
  onClearSaved: () => void;
  onUpdateSavedNote?: (id: string, note: string) => void;
  onNotify?: (msg: string) => void;
}

function downloadText(content: string, mime: string, filename: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function HistoryAndSavedView({
  mode,
  history,
  savedRecords,
  onRestoreHistory,
  onRerunHistory,
  onClearHistory,
  onRemoveSaved,
  onClearSaved,
  onUpdateSavedNote,
  onNotify,
}: HistoryAndSavedViewProps) {
  const [filterText, setFilterText] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const q = filterText.trim().toLowerCase();

  const filteredHistory = useMemo(() => {
    if (!q) return history;
    return history.filter((entry) => entry.queryDisplay.toLowerCase().includes(q));
  }, [history, q]);

  const filteredSaved = useMemo(() => {
    if (!q) return savedRecords;
    return savedRecords.filter(
      (item) =>
        item.database.toLowerCase().includes(q) ||
        item.query.toLowerCase().includes(q) ||
        (item.note || "").toLowerCase().includes(q) ||
        Object.values(item.record).some((v) => String(v).toLowerCase().includes(q))
    );
  }, [savedRecords, q]);

  function copyJson(id: string, payload: unknown) {
    navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
    setCopiedId(id);
    onNotify?.("Copied JSON");
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1300);
  }

  function exportSavedJson() {
    downloadText(JSON.stringify(filteredSaved, null, 2), "application/json", `oxint-saved-${Date.now()}.json`);
    onNotify?.("Exported saved JSON");
  }

  function exportSavedMd() {
    const lines = ["# Saved Evidence Dossier", ""];
    for (const item of filteredSaved) {
      lines.push(`## ${item.database} (Query: \`${item.query}\`)`);
      if (item.note) lines.push(`> Note: ${item.note}`);
      for (const [k, v] of Object.entries(item.record)) {
        lines.push(`- **${k}**: ${v}`);
      }
      lines.push("");
    }
    downloadText(lines.join("\n"), "text/markdown;charset=utf-8", `oxint-saved-${Date.now()}.md`);
    onNotify?.("Exported saved Markdown");
  }

  if (mode === "history") {
    return (
      <section className="paper-scope">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            marginBlockEnd: "1rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
            <HistoryIcon width={20} height={20} style={{ color: "var(--pine)" }} />
            <h2 style={{ margin: 0, fontSize: "1.55rem", fontWeight: 500 }}>History</h2>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            {history.length > 0 && (
              <div className="input-slot" style={{ inlineSize: "210px" }}>
                <input
                  type="text"
                  className={`ivory-input ${filterText ? "has-clear" : ""}`}
                  placeholder="Filter history..."
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  style={{ paddingBlock: "0.38rem", fontSize: "0.84rem" }}
                />
                {filterText && (
                  <span className="input-actions">
                    <button
                      type="button"
                      className="input-icon-btn"
                      aria-label="Clear filter"
                      onClick={() => setFilterText("")}
                    >
                      <CloseIcon width={13} height={13} />
                    </button>
                  </span>
                )}
              </div>
            )}
            {history.length > 0 && (
              <button type="button" className="paper-btn" onClick={onClearHistory}>
                Clear
              </button>
            )}
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="ivory-card" style={{ padding: "2.5rem", textAlign: "center" }}>
            <p style={{ margin: 0, color: "var(--slate-muted)" }}>
              {history.length === 0 ? "No searches yet." : "No matching history entries."}
            </p>
          </div>
        ) : (
          <div style={{ display: "grid", gap: "0.9rem" }}>
            {filteredHistory.map((entry) => (
              <div
                key={entry.id}
                className="ivory-card"
                style={{
                  padding: "1.1rem 1.25rem",
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.75rem",
                }}
              >
                <div style={{ minInlineSize: 0 }}>
                  <div className="font-mono" style={{ fontSize: "0.92rem", fontWeight: 600 }}>
                    {entry.queryDisplay}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "var(--slate-muted)", marginBlockStart: "0.25rem" }}>
                    {entry.totalDatabases} sources • {entry.totalResults} records •{" "}
                    {new Date(entry.createdAt).toLocaleString()}
                  </div>
                </div>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button type="button" className="paper-btn" onClick={() => onRestoreHistory(entry)}>
                    Open
                  </button>
                  <button type="button" className="pine-submit-btn" onClick={() => onRerunHistory(entry)}>
                    <SearchIcon width={15} height={15} />
                    <span>Re-run</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="paper-scope">
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          marginBlockEnd: "1rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
          <BookmarkIcon width={20} height={20} style={{ color: "var(--pine)" }} />
          <h2 style={{ margin: 0, fontSize: "1.55rem", fontWeight: 500 }}>Saved</h2>
        </div>
        <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", flexWrap: "wrap" }}>
          {savedRecords.length > 0 && (
            <>
              <div className="input-slot" style={{ inlineSize: "200px" }}>
                <input
                  type="text"
                  className={`ivory-input ${filterText ? "has-clear" : ""}`}
                  placeholder="Filter saved..."
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  style={{ paddingBlock: "0.38rem", fontSize: "0.84rem" }}
                />
                {filterText && (
                  <span className="input-actions">
                    <button
                      type="button"
                      className="input-icon-btn"
                      aria-label="Clear filter"
                      onClick={() => setFilterText("")}
                    >
                      <CloseIcon width={13} height={13} />
                    </button>
                  </span>
                )}
              </div>
              <button type="button" className="paper-btn" onClick={exportSavedMd}>
                <DownloadIcon width={14} height={14} />
                <span>MD</span>
              </button>
              <button type="button" className="paper-btn" onClick={exportSavedJson}>
                <DownloadIcon width={14} height={14} />
                <span>JSON</span>
              </button>
              <button type="button" className="paper-btn" onClick={onClearSaved}>
                Clear
              </button>
            </>
          )}
        </div>
      </div>

      {filteredSaved.length === 0 ? (
        <div className="ivory-card" style={{ padding: "2.5rem", textAlign: "center" }}>
          <p style={{ margin: 0, color: "var(--slate-muted)" }}>
            {savedRecords.length === 0 ? "No saved records yet." : "No matching saved records."}
          </p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "0.85rem" }}>
          {filteredSaved.map((item) => (
            <article key={item.id} className="ivory-card" style={{ padding: "1rem 1.1rem" }}>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.5rem",
                  marginBlockEnd: "0.65rem",
                }}
              >
                <div>
                  <strong style={{ color: "var(--pine)" }}>{item.database}</strong>
                  <span style={{ marginInlineStart: "0.6rem", fontSize: "0.8rem", color: "var(--slate-muted)" }}>
                    Query: <code className="font-mono">{item.query}</code>
                  </span>
                </div>
                <div style={{ display: "flex", gap: "0.45rem" }}>
                  <button
                    type="button"
                    className="paper-btn"
                    onClick={() => copyJson(item.id, item.record)}
                  >
                    <CopyIcon width={14} height={14} />
                    <span>{copiedId === item.id ? "Copied" : "Copy JSON"}</span>
                  </button>
                  <button type="button" className="paper-btn" onClick={() => onRemoveSaved(item.id)}>
                    Remove
                  </button>
                </div>
              </div>

              {onUpdateSavedNote && (
                <div style={{ marginBlockEnd: "0.65rem" }}>
                  <input
                    type="text"
                    className="ivory-input"
                    placeholder="Add case note..."
                    value={item.note || ""}
                    onChange={(e) => onUpdateSavedNote(item.id, e.target.value)}
                    style={{ fontSize: "0.8rem", paddingBlock: "0.35rem" }}
                  />
                </div>
              )}

              <div className="record-fields-grid">
                {Object.entries(item.record).map(([k, v]) => (
                  <div key={k} className="field-pill" style={{ cursor: "default" }}>
                    <span style={{ fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", color: "var(--slate-subtle)" }}>
                      {k}
                    </span>
                    <span className="font-mono" style={{ fontSize: "0.83rem" }}>
                      {v}
                    </span>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
