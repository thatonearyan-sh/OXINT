"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { NavTab } from "./Navbar";
import { CloseIcon, DownloadIcon, EyeMaskIcon, HistoryIcon, LayersIcon, SearchIcon } from "./Icons";

export interface PaletteAction {
  id: string;
  label: string;
  hint: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectTab: (tab: NavTab) => void;
  onQuickSearch: (query: string) => void;
  onToggleMask: () => void;
  maskPii: boolean;
  hasResults: boolean;
  onExportCsv: () => void;
  onExportMd: () => void;
  onExportCreds?: () => void;
  onSetMode?: (mode: "smart" | "exact" | "raw") => void;
  onSetLimit?: (limit: number) => void;
  showVaultTab?: boolean;
  canExport?: boolean;
  canBatch?: boolean;
  canTools?: boolean;
  onLogout?: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onSelectTab,
  onQuickSearch,
  onToggleMask,
  maskPii,
  hasResults,
  onExportCsv,
  onExportMd,
  onExportCreds,
  onSetMode,
  onSetLimit,
  showVaultTab = false,
  canExport = true,
  canBatch = true,
  canTools = true,
  onLogout,
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [filter, setFilter] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [isMac, setIsMac] = useState(true);

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || ""));
  }, []);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
      setFilter("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const actions: PaletteAction[] = useMemo(
    () => [
      {
        id: "nav-lookup",
        label: "Search",
        hint: "View",
        run: () => {
          onSelectTab("lookup");
          onClose();
        },
      },
      ...(canBatch
        ? [
            {
              id: "nav-batch",
              label: "Batch (up to 25)",
              hint: "View",
              run: () => {
                onSelectTab("batch");
                onClose();
              },
            },
          ]
        : []),
      ...(canTools
        ? [
            {
              id: "nav-pan",
              label: "Tools (PAN / IFSC / Pincode / IP / Domain / Address)",
              hint: "Toolbox",
              run: () => {
                onSelectTab("pan");
                onClose();
              },
            },
          ]
        : []),
      ...(showVaultTab
        ? [
            {
              id: "nav-vault",
              label: "Access Vault & Keys",
              hint: "System",
              run: () => {
                onSelectTab("vault");
                onClose();
              },
            },
          ]
        : []),
      {
        id: "nav-history",
        label: "History",
        hint: "View",
        run: () => {
          onSelectTab("history");
          onClose();
        },
      },
      {
        id: "nav-saved",
        label: "Saved",
        hint: "View",
        run: () => {
          onSelectTab("saved");
          onClose();
        },
      },
      {
        id: "toggle-mask",
        label: maskPii ? "Unmask PII" : "Mask PII",
        hint: "Privacy",
        run: () => {
          onToggleMask();
          onClose();
        },
      },
      ...(onSetMode
        ? [
            {
              id: "mode-smart",
              label: "Mode: Auto",
              hint: "Mode",
              run: () => {
                onSetMode("smart");
                onClose();
              },
            },
            {
              id: "mode-exact",
              label: "Mode: Exact Quoted",
              hint: "Mode",
              run: () => {
                onSetMode("exact");
                onClose();
              },
            },
          ]
        : []),
      ...(onSetLimit
        ? [
            {
              id: "limit-100",
              label: "Limit: 100",
              hint: "Limit",
              run: () => {
                onSetLimit(100);
                onClose();
              },
            },
            {
              id: "limit-1000",
              label: "Limit: 1,000",
              hint: "Limit",
              run: () => {
                onSetLimit(1000);
                onClose();
              },
            },
          ]
        : []),
      ...(hasResults && canExport
        ? [
            {
              id: "export-csv",
              label: "Export CSV",
              hint: "Download",
              run: () => {
                onExportCsv();
                onClose();
              },
            },
            {
              id: "export-md",
              label: "Export Markdown",
              hint: "Download",
              run: () => {
                onExportMd();
                onClose();
              },
            },
            ...(onExportCreds
              ? [
                  {
                    id: "export-creds",
                    label: "Export creds.txt",
                    hint: "Download",
                    run: () => {
                      onExportCreds();
                      onClose();
                    },
                  },
                ]
              : []),
          ]
        : []),
      ...(onLogout
        ? [
            {
              id: "session-logout",
              label: "Log out",
              hint: "Session",
              run: () => {
                onClose();
                onLogout();
              },
            },
          ]
        : []),
    ],
    [
      onSelectTab,
      onClose,
      maskPii,
      onToggleMask,
      onSetMode,
      onSetLimit,
      hasResults,
      onExportCsv,
      onExportMd,
      onExportCreds,
      canBatch,
      canTools,
      showVaultTab,
      canExport,
      onLogout,
    ]
  );

  const q = filter.trim().toLowerCase();
  const visible = q
    ? actions.filter(
        (a) => a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q)
      )
    : actions;

  function handleKeySubmit(e: React.FormEvent) {
    e.preventDefault();
    const chosen = visible[activeIdx] || visible[0];
    if (chosen) {
      chosen.run();
    } else if (filter.trim()) {
      onQuickSearch(filter.trim());
      onClose();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="cmd-dialog slate-scope"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown" && visible.length > 0) {
          e.preventDefault();
          setActiveIdx((prev) => (prev + 1) % visible.length);
        } else if (e.key === "ArrowUp" && visible.length > 0) {
          e.preventDefault();
          setActiveIdx((prev) => (prev - 1 + visible.length) % visible.length);
        }
      }}
      aria-label="Command palette"
    >
      <form onSubmit={handleKeySubmit} style={{ padding: "0.9rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", paddingBottom: "0.75rem", borderBlockEnd: "1px solid var(--border-slate)" }}>
          <SearchIcon width={18} height={18} style={{ color: "var(--mist)", flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setActiveIdx(0);
            }}
            placeholder={`Command or search (${isMac ? "⌘K" : "Ctrl+K"})...`}
            style={{
              flex: 1,
              background: "transparent",
              border: 0,
              color: "#FFFCF5",
              fontSize: "0.95rem",
              outline: "none",
            }}
          />
          {filter && (
            <button
              type="button"
              className="input-icon-btn is-dark"
              aria-label="Clear filter"
              onClick={() => {
                setFilter("");
                setActiveIdx(0);
                inputRef.current?.focus();
              }}
            >
              <CloseIcon width={15} height={15} />
            </button>
          )}
          <button type="button" className="slate-btn" onClick={onClose}>
            Esc
          </button>
        </div>

        <div style={{ display: "grid", gap: "0.25rem", marginBlockStart: "0.75rem", maxBlockSize: "55dvh", overflowY: "auto" }}>
          {visible.map((act, idx) => (
            <button
              key={act.id}
              type="button"
              className="cmd-item"
              onClick={act.run}
              onMouseEnter={() => setActiveIdx(idx)}
              style={
                idx === activeIdx
                  ? { backgroundColor: "rgba(169, 201, 213, 0.14)", borderColor: "rgba(169, 201, 213, 0.4)" }
                  : undefined
              }
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem" }}>
                {act.id.includes("export") ? (
                  <DownloadIcon width={15} height={15} style={{ color: "var(--mist)" }} />
                ) : act.id.includes("mask") ? (
                  <EyeMaskIcon masked={maskPii} width={15} height={15} style={{ color: "var(--mist)" }} />
                ) : act.id.includes("history") ? (
                  <HistoryIcon width={15} height={15} style={{ color: "var(--mist)" }} />
                ) : (
                  <LayersIcon width={15} height={15} style={{ color: "var(--mist)" }} />
                )}
                <span>{act.label}</span>
              </span>
              <span className="kbd-badge">{act.hint}</span>
            </button>
          ))}

          {visible.length === 0 && filter.trim() && (
            <button
              type="submit"
              className="cmd-item"
              style={{ borderColor: "var(--mist)" }}
            >
              <span>Search Archive for &quot;{filter.trim()}&quot;</span>
              <span className="kbd-badge">Enter</span>
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
