"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { detectIndianPhoneInfo } from "@/lib/india-tools";
import { detectInputSignal } from "@/lib/intel";
import type { OfferId } from "@/lib/offers";
import { isLikelyPan } from "@/lib/pan";
import { buildEmailVariants, buildPhoneVariants, clampLimit, estimateQuery, parseBatchInput } from "@/lib/query";
import type { KeyMode, QueryMode } from "@/lib/types";
import { CleanSelect } from "./CleanSelect";
import { CloseIcon, DocumentIcon, GlobeIcon, LayersIcon, LocationIcon, PivotIcon, SearchIcon, UploadIcon } from "./Icons";

export type TargetPreset = "auto" | "email" | "phone" | "name" | "vehicle" | "composite" | "pan";

interface HeroConsoleProps {
  queryText: string;
  onQueryChange: (val: string) => void;
  isBatch: boolean;
  onToggleBatch: (batch: boolean) => void;
  mode: QueryMode;
  onModeChange: (mode: QueryMode) => void;
  limit: number;
  onLimitChange: (limit: number) => void;
  lang: string;
  onLangChange: (lang: string) => void;
  bypassCache: boolean;
  onBypassCacheChange: (val: boolean) => void;
  keyMode: KeyMode;
  loading: boolean;
  batchProgress?: string | null;
  allowedOffers?: OfferId[];
  maxQueryLimit?: number;
  maxBatchSize?: number;
  onSubmit: () => void;
  onCancel?: () => void;
  onDecodePan?: (pan: string) => void;
}

const TARGET_CHIPS: {
  id: TargetPreset;
  label: string;
  placeholder: string;
  suggestedMode?: QueryMode;
  icon: React.ReactNode;
}[] = [
  {
    id: "auto",
    label: "All",
    placeholder: "Email, phone, name, IP or ID...",
    icon: <SearchIcon width={14} height={14} />,
  },
  {
    id: "email",
    label: "Email",
    placeholder: "user@gmail.com, user@, or @gmail.com",
    suggestedMode: "smart",
    icon: <DocumentIcon width={14} height={14} />,
  },
  {
    id: "phone",
    label: "Phone",
    placeholder: "+919876543210 or +79002206090",
    suggestedMode: "smart",
    icon: <LocationIcon width={14} height={14} />,
  },
  {
    id: "name",
    label: "Name / ID",
    placeholder: "Elon Musk, ShadowPlayer228, or 314159265",
    suggestedMode: "smart",
    icon: <GlobeIcon width={14} height={14} />,
  },
  {
    id: "vehicle",
    label: "VIN / Plate",
    placeholder: "XTA21150053965897 or O999MU777",
    suggestedMode: "smart",
    icon: <DocumentIcon width={14} height={14} />,
  },
  {
    id: "composite",
    label: "AND Combine",
    placeholder: "Petrov 79002206090  or  Maxim Moscow",
    suggestedMode: "smart",
    icon: <PivotIcon width={14} height={14} />,
  },
  {
    id: "pan",
    label: "PAN",
    placeholder: "ABCPD1234E",
    suggestedMode: "smart",
    icon: <DocumentIcon width={14} height={14} />,
  },
];

const LIMIT_OPTIONS = [100, 300, 500, 1000, 5000, 10000];
const LANG_OPTIONS = [
  { value: "en", label: "EN" },
  { value: "ru", label: "RU" },
  { value: "es", label: "ES" },
  { value: "de", label: "DE" },
  { value: "fr", label: "FR" },
];

export const HeroConsole = memo(function HeroConsole({
  queryText,
  onQueryChange,
  isBatch,
  onToggleBatch,
  mode,
  onModeChange,
  limit,
  onLimitChange,
  lang,
  onLangChange,
  bypassCache,
  onBypassCacheChange,
  keyMode,
  loading,
  batchProgress,
  allowedOffers,
  maxQueryLimit = 10000,
  maxBatchSize = 25,
  onSubmit,
  onCancel,
  onDecodePan,
}: HeroConsoleProps) {
  const [targetPreset, setTargetPreset] = useState<TargetPreset>("auto");
  const [multiAliasMode, setMultiAliasMode] = useState(false);
  const [andPrimary, setAndPrimary] = useState("");
  const [andSecondary, setAndSecondary] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visibleChips = useMemo(() => {
    if (!allowedOffers) return TARGET_CHIPS;
    const set = new Set(allowedOffers);
    const matches = TARGET_CHIPS.filter((c) => {
      if (c.id === "auto") return false;
      if (c.id === "email") return set.has("email");
      if (c.id === "phone") return set.has("phone");
      if (c.id === "name") return set.has("identity");
      if (c.id === "vehicle") return set.has("vehicle");
      if (c.id === "composite") return set.has("composite");
      if (c.id === "pan") return set.has("pan_decoder");
      return true;
    });
    if (matches.length >= 2) {
      return [TARGET_CHIPS[0], ...matches];
    }
    return matches;
  }, [allowedOffers]);
  const allowBatch = !allowedOffers || allowedOffers.includes("batch");
  const effectiveBatchCap = Math.max(1, Math.min(25, maxBatchSize));
  const allowedLimitOptions = useMemo(() => {
    const filtered = LIMIT_OPTIONS.filter((opt) => opt <= maxQueryLimit);
    return filtered.length > 0 ? filtered : [LIMIT_OPTIONS[0]];
  }, [maxQueryLimit]);
  const effectivePreset = visibleChips.some((c) => c.id === targetPreset)
    ? targetPreset
    : visibleChips[0]?.id || "auto";
  const activeChip = visibleChips.find((c) => c.id === effectivePreset) || TARGET_CHIPS[0];

  const signal = useMemo(() => detectInputSignal(queryText, isBatch), [queryText, isBatch]);
  const isOrTextarea = !isBatch && (multiAliasMode || queryText.includes("\n"));

  const estimate = useMemo(() => {
    const trimmed = queryText.trim();
    if (!trimmed) return null;
    const rawItems = isBatch
      ? trimmed
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      : trimmed;
    const items = parseBatchInput(rawItems, 250);
    if (items.length === 0) return null;
    const safeLimit = clampLimit(Math.min(limit, maxQueryLimit));
    const totalEstimatedCostUsd =
      Math.round(
        items.reduce((sum, item) => sum + estimateQuery(item, safeLimit, mode).estimatedCostUsd, 0) * 1_000_000
      ) / 1_000_000;
    return { count: items.length, totalEstimatedCostUsd };
  }, [queryText, isBatch, limit, maxQueryLimit, mode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        e.preventDefault();
        (isBatch ? textAreaRef.current : inputRef.current)?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBatch]);

  function handleChipClick(chip: (typeof TARGET_CHIPS)[number]) {
    setTargetPreset(chip.id);
    if (isBatch) onToggleBatch(false);
    if (chip.id !== "composite") setMultiAliasMode(false);
    if (chip.suggestedMode) onModeChange(chip.suggestedMode);
    if (chip.id !== "composite") {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  function updateComposite(p: string, s: string) {
    setAndPrimary(p);
    setAndSecondary(s);
    const combined = [p.trim(), s.trim()].filter(Boolean).join(" ");
    onQueryChange(combined);
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!queryText.trim()) {
      (isBatch || isOrTextarea ? textAreaRef.current : inputRef.current)?.focus();
      return;
    }
    onSubmit();
  }

  async function handleBatchFile(file?: File) {
    if (!file) return;
    const text = await file.text();
    const lines = text
      .split(/[\r\n,;]+/)
      .map((s) => s.trim().replace(/^["']|["']$/g, ""))
      .filter((s) => s.length > 0 && s.toLowerCase() !== "query" && s.toLowerCase() !== "email");
    const unique = Array.from(new Set(lines)).slice(0, 250);
    if (unique.length > 0) {
      onToggleBatch(true);
      onQueryChange(unique.join("\n"));
    }
  }

  const trimmedSingle = !isBatch ? queryText.trim() : "";
  const isSingleEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedSingle);
  const isSinglePhone = /^\+?[\d\s().-]{7,20}$/.test(trimmedSingle) && !trimmedSingle.includes("\n");
  const emailParts = isSingleEmail ? trimmedSingle.split("@") : null;
  const indianPhone = isSinglePhone ? detectIndianPhoneInfo(trimmedSingle) : null;

  return (
    <section className="hero-section slate-scope">
      <picture className="hero-bg-picture">
        <source
          media="(min-width: 768px)"
          srcSet="/assets/field-notes/connections-approved.webp"
        />
        <img
          src="/assets/field-notes/connections-approved.webp"
          alt=""
          className="hero-bg-img"
          fetchPriority="high"
        />
      </picture>
      <div className="hero-scrim" aria-hidden="true" />

      <div className="hero-inner">
        <div>
          <p className="field-workspace-eyebrow">Field notes / Search desk</p>
          <h1 className="hero-heading">Start here.</h1><p className="field-workspace-intro">Search a name, email, phone or ID.</p>

          <div className="search-console paper-scope">
            <div className="console-top-bar">
              <div className="chip-row" role="group" aria-label="Target type">
                {visibleChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className="chip-btn"
                    aria-pressed={!isBatch && effectivePreset === chip.id}
                    onClick={() => handleChipClick(chip)}
                  >
                    {chip.icon}
                    <span>{chip.label}</span>
                  </button>
                ))}
                {allowBatch && (
                  <>
                    <button
                      type="button"
                      className="chip-btn"
                      aria-pressed={!isBatch && isOrTextarea}
                      onClick={() => {
                        if (isBatch) onToggleBatch(false);
                        setMultiAliasMode((p) => !p);
                      }}
                    >
                      <span>OR Aliases</span>
                    </button>
                    <button
                      type="button"
                      className="chip-btn"
                      aria-pressed={isBatch}
                      onClick={() => {
                        setMultiAliasMode(false);
                        onToggleBatch(!isBatch);
                      }}
                    >
                      <LayersIcon width={14} height={14} />
                      <span>{isBatch ? "Batch ON" : "File / Batch"}</span>
                    </button>
                  </>
                )}
              </div>

              <span className="signal-badge">
                {signal.label}
              </span>
            </div>

            {!isBatch && targetPreset === "composite" && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 175px), 1fr))",
                  gap: "0.55rem",
                  marginBlockEnd: "0.75rem",
                }}
              >
                <div className="input-slot">
                  <input
                    type="text"
                    className={`ivory-input ${andPrimary ? "has-clear" : ""}`}
                    placeholder="Primary (Name, Nick, Email)"
                    aria-label="Composite primary term"
                    value={andPrimary}
                    onChange={(e) => updateComposite(e.target.value, andSecondary)}
                    style={{ fontSize: "0.86rem", paddingBlock: "0.48rem" }}
                  />
                  {andPrimary && (
                    <span className="input-actions">
                      <button
                        type="button"
                        className="input-icon-btn"
                        aria-label="Clear primary term"
                        onClick={() => updateComposite("", andSecondary)}
                      >
                        <CloseIcon width={14} height={14} />
                      </button>
                    </span>
                  )}
                </div>
                <div className="input-slot">
                  <input
                    type="text"
                    className={`ivory-input ${andSecondary ? "has-clear" : ""}`}
                    placeholder="Filter (Phone, City, DOB, IP, Pass)"
                    aria-label="Composite filter term"
                    value={andSecondary}
                    onChange={(e) => updateComposite(andPrimary, e.target.value)}
                    style={{ fontSize: "0.86rem", paddingBlock: "0.48rem" }}
                  />
                  {andSecondary && (
                    <span className="input-actions">
                      <button
                        type="button"
                        className="input-icon-btn"
                        aria-label="Clear filter term"
                        onClick={() => updateComposite(andPrimary, "")}
                      >
                        <CloseIcon width={14} height={14} />
                      </button>
                    </span>
                  )}
                </div>
              </div>
            )}

            <form onSubmit={handleFormSubmit}>
              <div className={`search-input-wrap ${isBatch || isOrTextarea ? "" : "is-single"}`}>
                {isBatch ? (
                  <div style={{ display: "grid", gap: "0.55rem" }}>
                    <textarea
                      ref={textAreaRef}
                      rows={4}
                      className="ivory-textarea font-mono"
                      placeholder={`Enter one search per line (up to ${effectiveBatchCap} at a time):\nexample@gmail.com\n+14155550199`}
                      aria-label="Batch search queries"
                      value={queryText}
                      onChange={(e) => onQueryChange(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault();
                          onSubmit();
                        }
                      }}
                      style={{ fontSize: "0.86rem" }}
                    />
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".txt,.csv"
                          hidden
                          onChange={(e) => void handleBatchFile(e.target.files?.[0])}
                        />
                        <button
                          type="button"
                          className="paper-btn"
                          style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <UploadIcon width={14} height={14} />
                          <span>Import UTF-8 .txt / .csv</span>
                        </button>
                        {queryText && (
                          <button
                            type="button"
                            className="paper-btn"
                            style={{ padding: "0.3rem 0.6rem", fontSize: "0.78rem" }}
                            onClick={() => {
                              onQueryChange("");
                              textAreaRef.current?.focus();
                            }}
                          >
                            <CloseIcon width={13} height={13} />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                      {signal.hint && (
                        <span style={{ fontSize: "0.76rem", color: "var(--slate-muted)" }}>
                          {signal.hint}
                        </span>
                      )}
                    </div>
                  </div>
                ) : isOrTextarea ? (
                  <div style={{ display: "grid", gap: "0.45rem" }}>
                    <textarea
                      ref={textAreaRef}
                      rows={3}
                      className="ivory-textarea font-mono"
                      placeholder={"Simultaneous OR lines for one subject:\nexample@gmail.com\nexample@\n+919876543210"}
                      aria-label="Multi-line simultaneous search"
                      value={queryText}
                      onChange={(e) => onQueryChange(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault();
                          onSubmit();
                        }
                      }}
                      style={{ fontSize: "0.88rem" }}
                    />
                    {queryText && (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: "0.73rem", color: "var(--slate-subtle)" }}>
                          ⌘+Enter to run
                        </span>
                        <button
                          type="button"
                          className="paper-btn"
                          style={{ padding: "0.24rem 0.55rem", fontSize: "0.74rem" }}
                          onClick={() => {
                            onQueryChange("");
                            textAreaRef.current?.focus();
                          }}
                        >
                          <CloseIcon width={12} height={12} />
                          <span>Clear</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="input-slot">
                    <input
                      ref={inputRef}
                      type="text"
                      className={`ivory-input ${queryText ? "has-clear" : ""}`}
                      placeholder={`${activeChip.placeholder}  (/ to focus)`}
                      aria-label="Search target"
                      value={queryText}
                      onChange={(e) => onQueryChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          if (queryText) onQueryChange("");
                          else inputRef.current?.blur();
                        }
                      }}
                    />
                    {queryText && (
                      <span className="input-actions">
                        <button
                          type="button"
                          className="input-icon-btn"
                          aria-label="Clear query"
                          title="Clear"
                          onClick={() => {
                            onQueryChange("");
                            setAndPrimary("");
                            setAndSecondary("");
                            inputRef.current?.focus();
                          }}
                        >
                          <CloseIcon width={15} height={15} />
                        </button>
                      </span>
                    )}
                  </div>
                )}

                <div style={{ display: "flex", gap: "0.45rem", flexWrap: "nowrap" }}>
                  <button type="submit" className="pine-submit-btn" disabled={loading}>
                    <SearchIcon width={18} height={18} />
                    <span>
                      {batchProgress
                        ? batchProgress
                        : loading
                          ? "Searching..."
                          : isBatch
                            ? "Run Batch"
                            : isOrTextarea
                              ? "Run All (OR)"
                              : "Search"}
                    </span>
                  </button>
                  {loading && onCancel && (
                    <button
                      type="button"
                      className="paper-btn"
                      onClick={onCancel}
                      aria-label="Cancel active search"
                      style={{ whiteSpace: "nowrap", fontWeight: 700 }}
                    >
                      <CloseIcon width={14} height={14} />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              </div>

              {!isBatch &&
                (Boolean(signal.hint && queryText.trim()) ||
                  (onDecodePan && isLikelyPan(queryText)) ||
                  isSingleEmail ||
                  isSinglePhone) && (
                  <div
                    style={{
                      marginBlockStart: "0.6rem",
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.45rem",
                      fontSize: "0.77rem",
                      color: "var(--slate-muted)",
                    }}
                  >
                    <span>
                      {queryText.trim() ? signal.hint : ""}
                      {indianPhone ? ` · ${indianPhone.e164} (${indianPhone.circle})` : ""}
                    </span>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                      {isSingleEmail && emailParts && (
                        <>
                          {allowBatch && (
                            <button
                              type="button"
                              className="paper-btn"
                              onClick={() => {
                                setMultiAliasMode(true);
                                onModeChange("raw");
                                onQueryChange(buildEmailVariants(trimmedSingle).join("\n"));
                              }}
                              style={{ padding: "0.22rem 0.6rem", fontSize: "0.74rem" }}
                            >
                              <span>+ {emailParts[0]}@ (All Domains)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="paper-btn"
                            onClick={() => {
                              onModeChange("raw");
                              onQueryChange(`@${emailParts[1]}`);
                            }}
                            style={{ padding: "0.22rem 0.6rem", fontSize: "0.74rem" }}
                          >
                            <span>@{emailParts[1]} Sweep</span>
                          </button>
                        </>
                      )}
                      {allowBatch && isSinglePhone && (
                        <button
                          type="button"
                          className="paper-btn"
                          onClick={() => {
                            setMultiAliasMode(true);
                            onModeChange("raw");
                            onQueryChange(buildPhoneVariants(trimmedSingle).join("\n"));
                          }}
                          style={{ padding: "0.22rem 0.6rem", fontSize: "0.74rem" }}
                        >
                          <span>+ Format Variants (OR)</span>
                        </button>
                      )}
                      {onDecodePan && isLikelyPan(queryText) && (
                        <button
                          type="button"
                          className="paper-btn"
                          onClick={() => onDecodePan(queryText.trim().toUpperCase())}
                          style={{ padding: "0.22rem 0.6rem", fontSize: "0.74rem", fontWeight: 700 }}
                        >
                          <DocumentIcon width={13} height={13} />
                          <span>Decode Offline ($0)</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

              <div className="controls-bar">
                <div className="control-group">
                  <div className="seg-group" role="group" aria-label="Query mode">
                    {(
                      [
                        { id: "smart", label: "Auto" },
                        { id: "exact", label: "Exact" },
                        { id: "raw", label: "Raw" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="seg-btn"
                        aria-pressed={mode === m.id}
                        onClick={() => onModeChange(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <CleanSelect
                    id="limit-select"
                    label="Limit"
                    value={Math.min(limit, maxQueryLimit)}
                    options={allowedLimitOptions.map((opt) => ({ value: opt, label: opt.toLocaleString() }))}
                    onChange={onLimitChange}
                  />
                  {maxQueryLimit < 10000 && (
                    <span className="pill-tag" title="Current plan search depth cap — upgrade on Pricing for 10,000">
                      Cap {maxQueryLimit.toLocaleString()}
                    </span>
                  )}

                  <CleanSelect
                    id="lang-select"
                    label="Lang"
                    value={lang}
                    options={LANG_OPTIONS}
                    onChange={onLangChange}
                  />
                </div>

                <div className="control-group">
                  <button
                    type="button"
                    className="chip-btn"
                    aria-pressed={bypassCache}
                    onClick={() => onBypassCacheChange(!bypassCache)}
                    style={{ borderRadius: "0.55rem", padding: "0.38rem 0.72rem" }}
                  >
                    <span>Fresh</span>
                  </button>

                  {estimate && (
                    <span className="estimate-pill" title={`Key: ${keyMode}`}>
                      <span>
                        ${estimate.totalEstimatedCostUsd.toFixed(4)}
                        {estimate.count > 1 ? ` (${estimate.count}x)` : ""}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
});
