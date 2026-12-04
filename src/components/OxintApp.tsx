"use client";

import { userFacingError } from "@/lib/user-facing-error";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SessionRole } from "@/lib/auth";
import type { ResearchCategory } from "@/lib/brand";
import { resultsToCredsTxt, resultsToCsv } from "@/lib/export";
import { analyzeResultsIntelligence, buildMarkdownDossier } from "@/lib/intel";
import type { OfferId } from "@/lib/offers";
import type { KeyMode, QueryMode, SearchApiResponse } from "@/lib/types";
import { CommandPalette } from "@/components/CommandPalette";
import { HeroConsole } from "@/components/HeroConsole";
import { HistoryAndSavedView, type HistoryEntry } from "@/components/HistoryAndSavedView";
import { ArrowUpIcon } from "@/components/Icons";
import { IntelDashboard, type PivotHop } from "@/components/IntelDashboard";
import { Navbar, type NavTab } from "@/components/Navbar";
import { PanAnalyzerView } from "@/components/PanAnalyzerView";
import { PasscodeGate, type AuthSuccessPayload } from "@/components/PasscodeGate";
import { QuickToolsLaunchpad } from "@/components/QuickToolsLaunchpad";
import { ResearchAtlas } from "@/components/ResearchAtlas";
import { ResultsWorkspace, type SavedRecordItem } from "@/components/ResultsWorkspace";
import { SiteFooter } from "@/components/SiteFooter";

const KeyVaultView = dynamic(
  () => import("@/components/KeyVaultView").then((m) => m.KeyVaultView),
  { ssr: false }
);

const HISTORY_KEY = "ocean_tool_history_v1";
const SAVED_KEY = "ocean_tool_saved_v1";
const SESSION_STATE_KEY = "oxint_session_state_v1";

const SEARCH_SCOPE_OFFERS: OfferId[] = ["email", "phone", "identity", "vehicle", "ip_leak", "composite"];
const TOOL_SCOPE_OFFERS: OfferId[] = ["pan_decoder", "bank_post", "ip_leak", "domain_dns", "address_gen"];

export interface OxintAppProps {
  initialAuthRequired: boolean;
  initialAuthenticated: boolean;
  initialKicked?: boolean;
  initialRole: "anon" | SessionRole;
  initialClientId?: string;
  initialFullName?: string;
  initialEmail?: string;
  initialAllowedOffers: OfferId[];
  initialCreditsUsd: number | null;
  initialDailyFreeRemaining?: number | null;
  initialDailyFreeLimit?: number | null;
  initialMaxQueryLimit?: number;
  initialMaxBatchSize?: number;
  initialGlobalFreeDailyLimit?: number;
  initialHasAppKey: boolean;
  initialDefaultKeyMode: KeyMode;
  initialOxapayReady?: boolean;
  initialTurnstileSiteKey?: string;
}

function downloadBlob(content: string, mime: string, filename: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Compact large upstream snapshots before storing to Web Storage to prevent QuotaExceededError. */
function compactResponseForStorage(res: SearchApiResponse): SearchApiResponse {
  return {
    ...res,
    results: res.results.slice(0, 25).map((item) => ({
      ...item,
      databases: item.databases.slice(0, 20).map((db) => ({
        ...db,
        records: db.records.slice(0, 25),
      })),
    })),
  };
}

function isQuotaError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}

export function OxintApp({
  initialAuthRequired,
  initialAuthenticated,
  initialKicked = false,
  initialRole,
  initialClientId,
  initialFullName,
  initialEmail,
  initialAllowedOffers,
  initialCreditsUsd,
  initialDailyFreeRemaining = null,
  initialDailyFreeLimit = null,
  initialMaxQueryLimit = 10000,
  initialMaxBatchSize = 25,
  initialGlobalFreeDailyLimit = 5,
  initialHasAppKey,
  initialDefaultKeyMode,
  initialOxapayReady = false,
  initialTurnstileSiteKey = "",
}: OxintAppProps) {
  const [authRequired] = useState(initialAuthRequired);
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [kickedNotice, setKickedNotice] = useState(initialKicked);
  const [sessionRole, setSessionRole] = useState<"anon" | SessionRole>(initialRole);
  const [clientId, setClientId] = useState<string | undefined>(initialClientId);
  const [userFullName, setUserFullName] = useState<string | undefined>(initialFullName);
  const [userEmail, setUserEmail] = useState<string | undefined>(initialEmail);
  const [allowedOffers, setAllowedOffers] = useState<OfferId[]>(initialAllowedOffers);
  const [creditsUsd, setCreditsUsd] = useState<number | null>(initialCreditsUsd);
  const [dailyFreeRemaining, setDailyFreeRemaining] = useState<number | null>(initialDailyFreeRemaining);
  const [dailyFreeLimit, setDailyFreeLimit] = useState<number | null>(initialDailyFreeLimit);
  const [maxQueryLimit, setMaxQueryLimit] = useState<number>(initialMaxQueryLimit);
  const [maxBatchSize, setMaxBatchSize] = useState<number>(initialMaxBatchSize);
  const [hasAppKey] = useState(initialHasAppKey);

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (initialRole === "key") {
      const set = new Set(initialAllowedOffers);
      if (SEARCH_SCOPE_OFFERS.some((o) => set.has(o))) return "lookup";
      if (TOOL_SCOPE_OFFERS.some((o) => set.has(o))) return "pan";
      return "history";
    }
    return "lookup";
  });
  const [activePan, setActivePan] = useState("ABCPD1234E");
  const [keyMode, setKeyMode] = useState<KeyMode>(initialDefaultKeyMode);
  const [maskPii, setMaskPii] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [queryText, setQueryText] = useState("");
  const [isBatch, setIsBatch] = useState(false);
  const [mode, setMode] = useState<QueryMode>("smart");
  const [limit, setLimit] = useState(() => Math.min(100, initialMaxQueryLimit));
  const [lang, setLang] = useState("en");
  const [bypassCache, setBypassCache] = useState(false);

  const [loading, setLoading] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedBatchItems, setFailedBatchItems] = useState<string[]>([]);
  const [response, setResponse] = useState<SearchApiResponse | null>(null);
  const [responseSeq, setResponseSeq] = useState(0);
  const [homeSeq, setHomeSeq] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showTopBtn, setShowTopBtn] = useState(false);

  const [pivotTrail, setPivotTrail] = useState<PivotHop[]>([]);
  const [activeHopIdx, setActiveHopIdx] = useState(0);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [savedRecords, setSavedRecords] = useState<SavedRecordItem[]>([]);
  const [enrichBanner, setEnrichBanner] = useState<{
    loading: boolean;
    kind: "ip" | "domain";
    value: string;
    cached?: boolean;
    result?: Record<string, unknown>;
    error?: string;
  } | null>(null);

  const router = useRouter();
  const abortRef = useRef<AbortController | null>(null);
  const isRunningRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authenticatedRef = useRef(authenticated);
  const pendingLogoutRef = useRef<Promise<void> | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    authenticatedRef.current = authenticated;
  }, [authenticated]);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMsg(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2000);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onScroll = () => setShowTopBtn(window.scrollY > 420);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Hydrate saved history, records, active session state, and URL params cleanly once
  useEffect(() => {
    try {
      const h = localStorage.getItem(HISTORY_KEY);
      if (h) setHistory(JSON.parse(h) as HistoryEntry[]);
      const s = localStorage.getItem(SAVED_KEY);
      if (s) setSavedRecords(JSON.parse(s) as SavedRecordItem[]);
    } catch {
      // Ignore corrupted Web Storage
    }

    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has("orderId") && params.has("claimToken")) {
        const ord = params.get("orderId") || "";
        const tok = params.get("claimToken") || "";
        window.location.replace(`/checkout?orderId=${encodeURIComponent(ord)}&claimToken=${encodeURIComponent(tok)}`);
        return;
      }
      const nextParam = params.get("next");
      if (authenticatedRef.current && nextParam && /^\/(?!\/)/.test(nextParam) && nextParam !== "/") {
        window.location.replace(nextParam);
        return;
      }
      const qParam = params.get("q");
      const modeParam = params.get("mode");
      const limitParam = params.get("limit");
      const tabParam = params.get("tab");

      const rawSession = sessionStorage.getItem(SESSION_STATE_KEY);
      if (rawSession) {
        const parsed = JSON.parse(rawSession) as {
          queryText?: string;
          isBatch?: boolean;
          mode?: QueryMode;
          limit?: number;
          lang?: string;
          activeTab?: NavTab;
          response?: SearchApiResponse | null;
          pivotTrail?: PivotHop[];
          activeHopIdx?: number;
        };
        const matchesUrlQuery = qParam === null || qParam === (parsed.queryText ?? "");
        if (typeof parsed.queryText === "string") setQueryText(parsed.queryText);
        if (typeof parsed.isBatch === "boolean") setIsBatch(parsed.isBatch);
        if (parsed.mode) setMode(parsed.mode);
        if (typeof parsed.limit === "number") setLimit(parsed.limit);
        if (typeof parsed.lang === "string") setLang(parsed.lang);
        if (parsed.activeTab) setActiveTab(parsed.activeTab);
        if (matchesUrlQuery && parsed.response) {
          setResponse(parsed.response);
          setResponseSeq(1);
        }
        if (matchesUrlQuery && Array.isArray(parsed.pivotTrail)) setPivotTrail(parsed.pivotTrail);
        if (matchesUrlQuery && typeof parsed.activeHopIdx === "number") setActiveHopIdx(parsed.activeHopIdx);
      }

      if (qParam !== null) {
        setQueryText(qParam);
        if (qParam.includes("\n")) setIsBatch(true);
      }
      if (modeParam === "smart" || modeParam === "exact" || modeParam === "raw") {
        setMode(modeParam);
      }
      if (limitParam) {
        const num = Number(limitParam);
        if (Number.isFinite(num) && num >= 100 && num <= 10000) setLimit(num);
      }
      if (
        tabParam === "lookup" ||
        tabParam === "batch" ||
        tabParam === "pan" ||
        tabParam === "history" ||
        tabParam === "saved" ||
        (tabParam === "vault" && initialRole === "root")
      ) {
        setActiveTab(tabParam);
        if (tabParam === "batch") setIsBatch(true);
      }
    } catch {
      // Ignore storage / URL parse errors
    } finally {
      setHydrated(true);
    }
  }, []);

  // Keep session synchronized across browser Back/Forward bfcache restores & stale prefetches
  useEffect(() => {
    let active = true;
    async function syncLiveSession() {
      if (pendingLogoutRef.current) return;
      try {
        const res = await fetch("/api/auth", { cache: "no-store", credentials: "same-origin" });
        if (pendingLogoutRef.current) return;
        const data = (await res.json()) as {
          authenticated?: boolean;
          kicked?: boolean;
          role?: "anon" | SessionRole;
          clientId?: string;
          fullName?: string;
          email?: string;
          allowedOffers?: OfferId[];
          creditsUsd?: number | null;
          dailyFreeRemaining?: number | null;
          dailyFreeEffectiveLimit?: number | null;
          maxQueryLimit?: number;
          maxBatchSize?: number;
        };
        if (!active || !res.ok) return;
        if (!data.authenticated && authRequired) {
          if (authenticatedRef.current) {
            authenticatedRef.current = false;
            setAuthenticated(false);
            setKickedNotice(Boolean(data.kicked));
            setSessionRole("anon");
            setClientId(undefined);
            setUserFullName(undefined);
            setUserEmail(undefined);
            setAllowedOffers([]);
            setCreditsUsd(null);
            setDailyFreeRemaining(null);
            setDailyFreeLimit(null);
            try {
              sessionStorage.removeItem(SESSION_STATE_KEY);
            } catch {
              // ignore
            }
          }
          return;
        }
        if (data.authenticated) {
          const wasAnon = !authenticatedRef.current;
          authenticatedRef.current = true;
          setAuthenticated(true);
          setKickedNotice(false);
          if (data.role) setSessionRole(data.role);
          setClientId(data.clientId);
          setUserFullName(data.fullName);
          setUserEmail(data.email);
          if (Array.isArray(data.allowedOffers)) setAllowedOffers(data.allowedOffers);
          setCreditsUsd(data.creditsUsd ?? null);
          setDailyFreeRemaining(data.dailyFreeRemaining ?? null);
          setDailyFreeLimit(data.dailyFreeEffectiveLimit ?? null);
          if (typeof data.maxQueryLimit === "number") setMaxQueryLimit(data.maxQueryLimit);
          if (typeof data.maxBatchSize === "number") setMaxBatchSize(data.maxBatchSize);
          if (wasAnon) {
            const nextParam = new URLSearchParams(window.location.search).get("next");
            if (nextParam && /^\/(?!\/)/.test(nextParam) && nextParam !== "/") {
              window.location.replace(nextParam);
            }
          }
        }
      } catch {
        // Ignore transient offline errors
      }
    }

    function onPageShow(e: PageTransitionEvent) {
      if (e.persisted) {
        void syncLiveSession();
      }
    }

    void syncLiveSession();
    window.addEventListener("pageshow", onPageShow);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [authRequired]);

  // Sync URL query params and compact active workspace to sessionStorage (only while unlocked)
  useEffect(() => {
    if (!hydrated || !authenticated) return;
    try {
      const currentParams = new URLSearchParams(window.location.search);
      const pendingNext = currentParams.get("next");
      if (pendingNext && /^\/(?!\/)/.test(pendingNext)) return;
      const params = new URLSearchParams();
      if (queryText.trim()) params.set("q", queryText.trim());
      if (mode !== "smart") params.set("mode", mode);
      if (limit !== 100) params.set("limit", String(limit));
      if (activeTab !== "lookup") params.set("tab", activeTab);
      const qs = params.toString();
      const targetUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
      if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
        window.history.replaceState(null, "", targetUrl);
      }
    } catch {
      // Ignore history API blocks
    }
  }, [hydrated, authenticated, queryText, mode, limit, activeTab]);

  useEffect(() => {
    if (!hydrated || !authenticated) return;
    try {
      sessionStorage.setItem(
        SESSION_STATE_KEY,
        JSON.stringify({
          queryText,
          isBatch,
          mode,
          limit,
          lang,
          activeTab,
          response: response ? compactResponseForStorage(response) : null,
          pivotTrail: pivotTrail.slice(-5).map((hop) => ({
            query: hop.query,
            response: compactResponseForStorage(hop.response),
          })),
          activeHopIdx,
        })
      );
    } catch {
      // Ignore sessionStorage limit if oversized
    }
  }, [hydrated, authenticated, queryText, isBatch, mode, limit, lang, activeTab, response, pivotTrail, activeHopIdx]);

  // Sync cross-device history & saved records from MongoDB whenever authenticated
  useEffect(() => {
    if (!authenticated && authRequired) return;
    let cancelled = false;
    fetch("/api/user-data", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            history?: HistoryEntry[];
            savedRecords?: SavedRecordItem[];
          } | null
        ) => {
          if (cancelled || !data?.ok) return;
          if (Array.isArray(data.history) && data.history.length > 0) {
            setHistory((prev) => {
              const seen = new Set<string>();
              const merged: HistoryEntry[] = [];
              for (const item of [...data.history!, ...prev]) {
                const sig = `${item.queryDisplay}|${item.mode}|${item.limit}|${item.createdAt.slice(0, 16)}`;
                if (seen.has(sig)) continue;
                seen.add(sig);
                merged.push(item);
              }
              return merged.slice(0, 40);
            });
          }
          if (Array.isArray(data.savedRecords) && data.savedRecords.length > 0) {
            setSavedRecords((prev) => {
              const byId = new Map<string, SavedRecordItem>();
              for (const item of prev) byId.set(item.id, item);
              for (const item of data.savedRecords!) byId.set(item.id, item);
              return Array.from(byId.values());
            });
          }
        }
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [authenticated, authRequired]);

  // Global Cmd/Ctrl+K for Command Palette (only when unlocked)
  useEffect(() => {
    if (!authenticated && authRequired) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [authenticated, authRequired]);

  const persistHistory = useCallback((next: HistoryEntry[]) => {
    const compacted = next.slice(0, 30).map((entry) => ({
      ...entry,
      response: compactResponseForStorage(entry.response),
    }));
    setHistory(compacted);
    let candidate = [...compacted];
    while (candidate.length >= 0) {
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(candidate));
        return;
      } catch (err) {
        if (isQuotaError(err) && candidate.length > 0) {
          candidate.pop();
        } else {
          return;
        }
      }
    }
  }, []);

  const persistSaved = useCallback((next: SavedRecordItem[]) => {
    setSavedRecords(next);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    } catch {
      // Saved records list is small unless huge; fail safely
    }
  }, []);

  const handleCancelSearch = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      showToast("Stopping search...");
    }
  }, [showToast]);

  const runSearch = useCallback(
    async (override?: {
      query: string | string[];
      mode?: QueryMode;
      limit?: number;
      isPivot?: boolean;
      forceFresh?: boolean;
    }) => {
      if (isRunningRef.current) return;

      const rawText = override ? override.query : queryText;
      const effectiveMode = override?.mode ?? mode;
      const effectiveLimit = Math.min(override?.limit ?? limit, maxQueryLimit);
      const effectiveBypass = override?.forceFresh ?? bypassCache;

      const payloadQuery = Array.isArray(rawText)
        ? rawText.map((s) => s.trim()).filter(Boolean)
        : isBatch
          ? rawText
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean)
          : rawText.trim();

      if (!payloadQuery || (Array.isArray(payloadQuery) && payloadQuery.length === 0)) {
        return;
      }

      isRunningRef.current = true;
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setBatchProgress(null);
      setErrorMsg(null);
      setFailedBatchItems([]);
      setActiveTab(Array.isArray(payloadQuery) && payloadQuery.length > 1 ? "batch" : "lookup");

      const items = Array.isArray(payloadQuery) ? payloadQuery : [payloadQuery];
      const isMultiTarget = Array.isArray(payloadQuery);
      const effectiveBatchSize = Math.max(1, Math.min(25, maxBatchSize));
      const chunks: string[][] = [];
      for (let i = 0; i < items.length; i += effectiveBatchSize) {
        chunks.push(items.slice(i, i + effectiveBatchSize));
      }

      const mergedResults: SearchApiResponse["results"] = [];
      let totalCostUsd = 0;
      let totalTimeSec = 0;
      let cacheHits = 0;
      let freeRequestsLeft: number | undefined;
      let appBalance: number | undefined;
      let activeKeyMode: KeyMode = keyMode;

      try {
        for (let idx = 0; idx < chunks.length; idx += 1) {
          if (controller.signal.aborted) {
            throw new DOMException("Aborted", "AbortError");
          }
          if (chunks.length > 1) {
            setBatchProgress(`Searching group ${idx + 1} of ${chunks.length}`);
          }

          const chunkTimer = setTimeout(() => controller.abort(), 42_000);
          const chunkPayload = isMultiTarget ? chunks[idx] : chunks[idx][0];
          let res: Response;
          try {
            res = await fetch("/api/search", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: controller.signal,
              body: JSON.stringify({
                query: chunkPayload,
                limit: effectiveLimit,
                lang,
                mode: effectiveMode,
                keyMode,
                bypassCache: effectiveBypass,
              }),
            });
          } finally {
            clearTimeout(chunkTimer);
          }

          const rawBody = await res.text();
          let chunkData: (SearchApiResponse & {
            ok?: boolean;
            error?: string;
            kicked?: boolean;
            maxQueryLimit?: number;
            maxBatchSize?: number;
          }) | null = null;
          try {
            chunkData = JSON.parse(rawBody) as SearchApiResponse & {
              ok?: boolean;
              error?: string;
              kicked?: boolean;
              maxQueryLimit?: number;
              maxBatchSize?: number;
            };
          } catch {
            chunkData = null;
          }

          if (res.status === 401) {
            setAuthenticated(false);
            if (chunkData?.kicked) setKickedNotice(true);
            setErrorMsg(userFacingError(chunkData?.error, "Session locked. Please enter your passcode.", res.status));
            return;
          }

          if (chunkData?.dailyFreeRemaining !== undefined) {
            setDailyFreeRemaining(chunkData.dailyFreeRemaining);
          }
          if (chunkData?.dailyFreeLimit !== undefined) {
            setDailyFreeLimit(chunkData.dailyFreeLimit);
          }
          if (typeof chunkData?.maxQueryLimit === "number") {
            setMaxQueryLimit(chunkData.maxQueryLimit);
            setLimit((prev) => Math.min(prev, chunkData.maxQueryLimit as number));
          }
          if (typeof chunkData?.maxBatchSize === "number") {
            setMaxBatchSize(chunkData.maxBatchSize);
          }

          if (!res.ok || !chunkData || !chunkData.ok) {
            const msg =
              userFacingError(chunkData?.error,
              res.status === 504
                ? "The search took too long. Try a lower result limit or retry the remaining searches."
                : "Could not complete the search. Please try again.", res.status);
            if (mergedResults.length > 0) {
              setFailedBatchItems(items.slice(idx * effectiveBatchSize));
            }
            setErrorMsg(msg);
            break;
          }

          mergedResults.push(...chunkData.results);
          totalCostUsd = Math.round((totalCostUsd + chunkData.totalCostUsd) * 1_000_000) / 1_000_000;
          totalTimeSec = Math.round((totalTimeSec + chunkData.totalTimeSec) * 1000) / 1000;
          cacheHits += chunkData.cacheHits;
          activeKeyMode = chunkData.keyMode;
          if (chunkData.freeRequestsLeft !== undefined) freeRequestsLeft = chunkData.freeRequestsLeft;
          if (chunkData.appBalance !== undefined) appBalance = chunkData.appBalance;
          if (chunkData.remainingCreditsUsd !== undefined) {
            setCreditsUsd(chunkData.remainingCreditsUsd);
          }
        }

        if (mergedResults.length === 0) {
          return;
        }

        const data: SearchApiResponse = {
          ok: true,
          count: mergedResults.length,
          results: mergedResults,
          totalCostUsd,
          totalTimeSec,
          cacheHits,
          keyMode: activeKeyMode,
          ...(freeRequestsLeft !== undefined ? { freeRequestsLeft } : {}),
          ...(appBalance !== undefined ? { appBalance } : {}),
        };

        setResponse(data);
        setResponseSeq((s) => s + 1);
        const totalDbs = data.results.reduce((acc, r) => acc + r.totalDatabases, 0);
        const totalHits = data.results.reduce((acc, r) => acc + r.totalResults, 0);

        const display = Array.isArray(payloadQuery)
          ? `${payloadQuery[0]} (+${payloadQuery.length - 1})`
          : payloadQuery;

        if (override?.isPivot) {
          setPivotTrail((prev) => {
            const next = [...prev.slice(0, activeHopIdx + 1), { query: display, response: data }];
            setActiveHopIdx(next.length - 1);
            return next;
          });
        } else {
          setPivotTrail([{ query: display, response: data }]);
          setActiveHopIdx(0);
        }

        const entry: HistoryEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          queryDisplay: display,
          rawQuery: isMultiTarget ? items.slice(0, 25) : payloadQuery,
          limit: effectiveLimit,
          mode: effectiveMode,
          createdAt: new Date().toISOString(),
          totalDatabases: totalDbs,
          totalResults: totalHits,
          response: data,
        };
        persistHistory([entry, ...history]);

        requestAnimationFrame(() => {
          const target = document.getElementById("workspace-results");
          if (target) {
            const top = target.getBoundingClientRect().top;
            if (top > window.innerHeight * 0.72) {
              target.scrollIntoView({ behavior: "smooth", block: "start" });
            }
          }
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          if (mergedResults.length > 0) {
            const partialData: SearchApiResponse = {
              ok: true,
              count: mergedResults.length,
              results: mergedResults,
              totalCostUsd,
              totalTimeSec,
              cacheHits,
              keyMode: activeKeyMode,
            };
            setResponse(partialData);
            setResponseSeq((s) => s + 1);
          }
          setErrorMsg("Search stopped or timed out. Partial results (if any) are shown below.");
        } else {
          setErrorMsg("Could not connect. Check your connection and try again.");
        }
      } finally {
        isRunningRef.current = false;
        abortRef.current = null;
        setLoading(false);
        setBatchProgress(null);
      }
    },
    [queryText, isBatch, mode, limit, maxQueryLimit, maxBatchSize, bypassCache, lang, keyMode, activeHopIdx, history, persistHistory]
  );

  const handleExpandLinked = useCallback(
    (values: string[]) => {
      const clean = values.map((v) => v.trim()).filter(Boolean).slice(0, 12);
      if (clean.length === 0) return;
      void runSearch({ query: clean, mode: "smart", limit, isPivot: true });
    },
    [runSearch, limit]
  );

  const handlePivotSearch = useCallback(
    (val: string) => {
      setIsBatch(false);
      setActiveTab("lookup");
      setQueryText(val);
      setMode("smart");
      void runSearch({ query: val, mode: "smart", limit, isPivot: true });
    },
    [runSearch, limit]
  );

  const openPanDecoder = useCallback((pan: string) => {
    setActivePan(pan.trim().toUpperCase());
    setActiveTab("pan");
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const handleLogout = useCallback(() => {
    abortRef.current?.abort();
    isRunningRef.current = false;
    setLoading(false);
    setBatchProgress(null);
    setPaletteOpen(false);
    authenticatedRef.current = false;
    setAuthenticated(false);
    setKickedNotice(false);
    setSessionRole("anon");
    setClientId(undefined);
    setUserFullName(undefined);
    setUserEmail(undefined);
    setAllowedOffers([]);
    setCreditsUsd(null);
    setDailyFreeRemaining(null);
    setDailyFreeLimit(null);
    setMaxQueryLimit(10000);
    setMaxBatchSize(25);
    setActiveTab("lookup");
    setIsBatch(false);
    setQueryText("");
    setResponse(null);
    setPivotTrail([]);
    setActiveHopIdx(0);
    setErrorMsg(null);
    setFailedBatchItems([]);
    setEnrichBanner(null);
    try {
      sessionStorage.removeItem(SESSION_STATE_KEY);
      window.history.replaceState(null, "", window.location.pathname || "/");
    } catch {
      // Ignore storage/history API errors
    }

    const reqPromise = fetch("/api/auth", {
      method: "DELETE",
      credentials: "same-origin",
      cache: "no-store",
      keepalive: true,
    })
      .then(() => {
        if (!authenticatedRef.current) {
          router.refresh();
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (pendingLogoutRef.current === reqPromise) {
          pendingLogoutRef.current = null;
        }
      });

    pendingLogoutRef.current = reqPromise;
  }, [router]);

  const waitPendingLogout = useCallback(async () => {
    const pending = pendingLogoutRef.current;
    if (!pending) return;
    await Promise.race([
      pending.catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 2500)),
    ]);
  }, []);

  const handleAuthSuccess = useCallback(
    (payload: AuthSuccessPayload) => {
      authenticatedRef.current = true;
      setAuthenticated(true);
      setKickedNotice(false);
      setSessionRole(payload.role);
      setClientId(payload.clientId);
      setUserFullName(payload.fullName);
      setUserEmail(payload.email);
      setAllowedOffers(payload.allowedOffers);
      setCreditsUsd(payload.creditsUsd);
      setDailyFreeRemaining(payload.dailyFreeRemaining);
      setDailyFreeLimit(payload.dailyFreeEffectiveLimit);
      const nextMaxLimit = typeof payload.maxQueryLimit === "number" ? payload.maxQueryLimit : 10000;
      const nextMaxBatch = typeof payload.maxBatchSize === "number" ? payload.maxBatchSize : 25;
      setMaxQueryLimit(nextMaxLimit);
      setMaxBatchSize(nextMaxBatch);
      setLimit((prev) => Math.min(prev, nextMaxLimit));
      setErrorMsg(null);
      if (payload.evictedOldest) {
        showToast("2 active devices reached — signed out oldest session.");
      }
      if (payload.autoRoute === "vault") {
        setActiveTab("vault");
      } else {
        const set = new Set(payload.allowedOffers);
        const hasSearch = SEARCH_SCOPE_OFFERS.some((o) => set.has(o));
        const hasTools = TOOL_SCOPE_OFFERS.some((o) => set.has(o));
        setActiveTab(hasSearch ? "lookup" : hasTools ? "pan" : "lookup");
      }
      try {
        const nextParam = new URLSearchParams(window.location.search).get("next");
        if (nextParam && /^\/(?!\/)/.test(nextParam) && nextParam !== "/") {
          window.location.replace(nextParam);
          return;
        }
        if (window.location.search.includes("orderId=") || window.location.search.includes("signup=")) {
          window.history.replaceState(null, "", window.location.pathname || "/");
        }
      } catch {
        // Ignore history error
      }
      // The sign-in form now follows a long editorial landing page; return the
      // newly mounted workspace to its search controls rather than the old scroll position.
      requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
      router.refresh();
    },
    [router, showToast]
  );

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    if (tab === "batch") setIsBatch(true);
    if (tab === "lookup") setIsBatch(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const handleResetHome = useCallback(() => {
    abortRef.current?.abort();
    isRunningRef.current = false;
    setLoading(false);
    setBatchProgress(null);
    const set = new Set(allowedOffers);
    const hasSearch = sessionRole !== "key" || SEARCH_SCOPE_OFFERS.some((o) => set.has(o));
    const hasTools = sessionRole !== "key" || TOOL_SCOPE_OFFERS.some((o) => set.has(o));
    setActiveTab(hasSearch ? "lookup" : hasTools ? "pan" : "history");
    setIsBatch(false);
    setQueryText("");
    setMode("smart");
    setLimit(100);
    setResponse(null);
    setPivotTrail([]);
    setActiveHopIdx(0);
    setErrorMsg(null);
    setFailedBatchItems([]);
    setEnrichBanner(null);
    setHomeSeq((s) => s + 1);
    try {
      sessionStorage.removeItem(SESSION_STATE_KEY);
      window.history.replaceState(null, "", window.location.pathname || "/");
    } catch {
      // Ignore storage/history API errors
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [allowedOffers, sessionRole]);

  const handleToggleSaved = useCallback(
    (item: SavedRecordItem) => {
      const exists = savedRecords.some((s) => s.id === item.id);
      const next = exists ? savedRecords.filter((s) => s.id !== item.id) : [item, ...savedRecords];
      persistSaved(next);
      showToast(exists ? "Removed from saved" : "Saved record");
      if (exists) {
        void fetch(`/api/user-data?kind=saved&id=${encodeURIComponent(item.id)}`, { method: "DELETE" }).catch(() => undefined);
      } else {
        void fetch("/api/user-data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ item }),
        }).catch(() => undefined);
      }
    },
    [savedRecords, persistSaved, showToast]
  );

  const handleUpdateSavedNote = useCallback(
    (id: string, note: string) => {
      const next = savedRecords.map((s) => (s.id === id ? { ...s, note } : s));
      persistSaved(next);
      void fetch("/api/user-data", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ savedId: id, note }),
      }).catch(() => undefined);
    },
    [savedRecords, persistSaved]
  );

  const refreshSessionScope = useCallback(async () => {
    try {
      const res = await fetch("/api/auth", { cache: "no-store" });
      const data = (await res.json()) as {
        authenticated?: boolean;
        role?: SessionRole;
        clientId?: string;
        fullName?: string;
        email?: string;
        allowedOffers?: OfferId[];
        creditsUsd?: number | null;
        dailyFreeRemaining?: number | null;
        dailyFreeEffectiveLimit?: number | null;
        maxQueryLimit?: number;
        maxBatchSize?: number;
      };
      if (res.ok && data.authenticated) {
        if (data.role) setSessionRole(data.role);
        setClientId(data.clientId);
        setUserFullName(data.fullName);
        setUserEmail(data.email);
        if (Array.isArray(data.allowedOffers)) setAllowedOffers(data.allowedOffers);
        setCreditsUsd(data.creditsUsd ?? null);
        setDailyFreeRemaining(data.dailyFreeRemaining ?? null);
        setDailyFreeLimit(data.dailyFreeEffectiveLimit ?? null);
        if (typeof data.maxQueryLimit === "number") {
          setMaxQueryLimit(data.maxQueryLimit);
          setLimit((prev) => Math.min(prev, data.maxQueryLimit as number));
        }
        if (typeof data.maxBatchSize === "number") {
          setMaxBatchSize(data.maxBatchSize);
        }
        setErrorMsg(null);
        showToast("Plan upgraded");
        try {
          if (window.location.search.includes("orderId=")) {
            window.history.replaceState(null, "", window.location.pathname || "/");
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore transient refresh error
    }
  }, [showToast]);

  const handleEnrichEntity = useCallback(async (kind: "ip" | "domain", value: string) => {
    setEnrichBanner({ loading: true, kind, value });
    try {
      const res = await fetch("/api/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: kind, value }),
      });
      const text = await res.text();
      let data: {
        ok?: boolean;
        error?: string;
        kicked?: boolean;
        cached?: boolean;
        result?: Record<string, unknown>;
        dailyFreeRemaining?: number | null;
        dailyFreeLimit?: number | null;
      } = {};
      try {
        data = JSON.parse(text);
      } catch {
        data = {};
      }
      if (data.dailyFreeRemaining !== undefined) setDailyFreeRemaining(data.dailyFreeRemaining);
      if (data.dailyFreeLimit !== undefined) setDailyFreeLimit(data.dailyFreeLimit);
      if (res.status === 401) {
        setAuthenticated(false);
        if (data.kicked) setKickedNotice(true);
        setEnrichBanner(null);
        return;
      }
      if (!res.ok || !data.ok || !data.result) {
        setEnrichBanner({
          loading: false,
          kind,
          value,
          error: userFacingError(data.error, "Could not complete the lookup. Please try again.", res.status),
        });
        return;
      }
      setEnrichBanner({
        loading: false,
        kind,
        value,
        cached: Boolean(data.cached),
        result: data.result,
      });
    } catch {
      setEnrichBanner({ loading: false, kind, value, error: "Could not complete the lookup. Check your connection and try again." });
    }
  }, []);

  const handleSelectCategory = useCallback((cat: ResearchCategory) => {
    const wantsBatch = cat.sampleQuery.includes("\n");
    setIsBatch(wantsBatch);
    setActiveTab(wantsBatch ? "batch" : "lookup");
    setMode(cat.mode);
    setQueryText(cat.sampleQuery);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleQuickSample = useCallback(
    (sample: string, sampleMode: QueryMode, batch: boolean = false) => {
      setIsBatch(batch);
      setActiveTab(batch ? "batch" : "lookup");
      setMode(sampleMode);
      setQueryText(sample);
      void runSearch({ query: batch ? sample.split("\n") : sample, mode: sampleMode, limit });
    },
    [runSearch, limit]
  );

  const exportCurrentCsv = useCallback(() => {
    if (!response) return;
    downloadBlob(resultsToCsv(response.results, true), "text/csv;charset=utf-8", `oxint-${Date.now()}.csv`);
  }, [response]);

  const exportCurrentMd = useCallback(() => {
    if (!response) return;
    downloadBlob(
      buildMarkdownDossier(response.results),
      "text/markdown;charset=utf-8",
      `oxint-brief-${Date.now()}.md`
    );
  }, [response]);

  const exportCurrentCreds = useCallback(() => {
    if (!response) return;
    const txt = resultsToCredsTxt(response.results);
    if (!txt) {
      showToast("No credentials extracted in current results");
      return;
    }
    downloadBlob(txt, "text/plain;charset=utf-8", `oxint-creds-${Date.now()}.txt`);
  }, [response, showToast]);

  const savedIds = useMemo(() => new Set(savedRecords.map((s) => s.id)), [savedRecords]);
  const intel = useMemo(() => (response ? analyzeResultsIntelligence(response.results) : null), [response]);
  const isLocked = authRequired && !authenticated;
  const offerScopeArg = sessionRole === "key" ? allowedOffers : undefined;
  const allowSet = useMemo(() => new Set(allowedOffers), [allowedOffers]);
  const canSearch = sessionRole !== "key" || SEARCH_SCOPE_OFFERS.some((o) => allowSet.has(o));
  const canBatch = sessionRole !== "key" || allowSet.has("batch");
  const canTools = sessionRole !== "key" || TOOL_SCOPE_OFFERS.some((o) => allowSet.has(o));
  const canExport = sessionRole !== "key" || allowSet.has("exports");
  const canPan = sessionRole !== "key" || allowSet.has("pan_decoder");
  const canEnrichAny = sessionRole !== "key" || allowSet.has("ip_leak") || allowSet.has("domain_dns");

  const handleScopedEnrich = useCallback(
    (kind: "ip" | "domain", value: string) => {
      if (sessionRole === "key") {
        if (kind === "ip" && !allowSet.has("ip_leak")) {
          showToast("IP enrichment not included in your plan");
          return;
        }
        if (kind === "domain" && !allowSet.has("domain_dns")) {
          showToast("Domain enrichment not included in your plan");
          return;
        }
      }
      void handleEnrichEntity(kind, value);
    },
    [sessionRole, allowSet, showToast, handleEnrichEntity]
  );

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      {!isLocked && <Navbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onResetHome={handleResetHome}
        keyMode={keyMode}
        onToggleKeyMode={() => setKeyMode((prev) => (prev === "personal" ? "app" : "personal"))}
        hasAppKey={hasAppKey}
        allowKeyModeToggle={sessionRole !== "key"}
        allowedOffers={offerScopeArg}
        showVaultTab={authenticated && sessionRole === "root"}
        clientId={clientId}
        creditsUsd={creditsUsd}
        dailyFreeRemaining={dailyFreeRemaining}
        dailyFreeLimit={dailyFreeLimit}
        showUpgradeBtn={authenticated && sessionRole === "key"}
        showAccountLink={authenticated}
        onOpenUpgrade={() => router.push("/checkout")}
        maskPii={maskPii}
        onToggleMaskPii={() => setMaskPii((p) => !p)}
        onOpenPalette={() => setPaletteOpen(true)}
        authRequired={authRequired}
        authenticated={authenticated}
        onLogout={handleLogout}
        historyCount={history.length}
        savedCount={savedRecords.length}
      />}

      {isLocked ? (
        <main style={{ flex: 1 }}>
          <PasscodeGate
            kickedNotice={kickedNotice}
            oxapayReady={initialOxapayReady}
            freeDailyLimit={initialGlobalFreeDailyLimit}
            turnstileSiteKey={initialTurnstileSiteKey}
            onBeforeAuth={waitPendingLogout}
            onSuccess={handleAuthSuccess}
          />
        </main>
      ) : (
        <main style={{ flex: 1 }}>
          {(activeTab === "lookup" || activeTab === "batch") && canSearch && (
            <HeroConsole
              key={homeSeq}
              queryText={queryText}
              onQueryChange={setQueryText}
              isBatch={isBatch}
              onToggleBatch={(b) => {
                setIsBatch(b);
                setActiveTab(b ? "batch" : "lookup");
              }}
              mode={mode}
              onModeChange={setMode}
              limit={limit}
              onLimitChange={setLimit}
              lang={lang}
              onLangChange={setLang}
              bypassCache={bypassCache}
              onBypassCacheChange={setBypassCache}
              keyMode={keyMode}
              loading={loading}
              batchProgress={batchProgress}
              allowedOffers={offerScopeArg}
              maxQueryLimit={maxQueryLimit}
              maxBatchSize={maxBatchSize}
              onSubmit={() => void runSearch()}
              onCancel={handleCancelSearch}
              onDecodePan={canPan ? openPanDecoder : undefined}
            />
          )}

          <div id="workspace-results" className="workspace-main field-workspace">
            {errorMsg && (
              <div
                role="alert"
                className="ivory-card"
                style={{
                  padding: "0.95rem 1.15rem",
                  marginBlockEnd: "1.5rem",
                  borderColor: "var(--slate)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "0.75rem",
                }}
              >
                <span style={{ fontWeight: 600, fontSize: "0.92rem" }}>{errorMsg}</span>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  {sessionRole === "key" && /upgrade|quota|balance|plan/i.test(errorMsg) && (
                    <button
                      type="button"
                      className="pine-submit-btn"
                      onClick={() => router.push("/checkout")}
                    >
                      Upgrade / Top Up
                    </button>
                  )}
                  {failedBatchItems.length > 0 && (
                    <button
                      type="button"
                      className="pine-submit-btn"
                      onClick={() => void runSearch({ query: failedBatchItems, mode, limit })}
                    >
                      Retry Remaining ({failedBatchItems.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="paper-btn"
                    onClick={() => {
                      setErrorMsg(null);
                      setFailedBatchItems([]);
                    }}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {activeTab === "vault" && sessionRole === "root" ? (
              <KeyVaultView onNotify={showToast} />
            ) : activeTab === "pan" && canTools ? (
              <PanAnalyzerView
                initialPan={activePan}
                allowedOffers={offerScopeArg}
                onCrossCheckArchive={(targetQuery, preferredMode) => {
                  const chosenMode = preferredMode ?? "smart";
                  setIsBatch(false);
                  setActiveTab("lookup");
                  setQueryText(targetQuery);
                  setMode(chosenMode);
                  void runSearch({ query: targetQuery, mode: chosenMode, limit });
                }}
              />
            ) : activeTab === "history" || activeTab === "saved" ? (
              <HistoryAndSavedView
                mode={activeTab}
                history={history}
                savedRecords={savedRecords}
                onRestoreHistory={(entry) => {
                  setResponse(entry.response);
                  setResponseSeq((s) => s + 1);
                  setPivotTrail([{ query: entry.queryDisplay, response: entry.response }]);
                  setActiveHopIdx(0);
                  setActiveTab(Array.isArray(entry.rawQuery) && canBatch ? "batch" : "lookup");
                }}
                onRerunHistory={(entry) => {
                  const batchFlag = Array.isArray(entry.rawQuery) && entry.rawQuery.length > 1;
                  setIsBatch(batchFlag);
                  setQueryText(Array.isArray(entry.rawQuery) ? entry.rawQuery.join("\n") : entry.rawQuery);
                  setMode(entry.mode);
                  setLimit(entry.limit);
                  void runSearch({ query: entry.rawQuery, mode: entry.mode, limit: entry.limit });
                }}
                onClearHistory={() => {
                  persistHistory([]);
                  void fetch("/api/user-data?kind=history", { method: "DELETE" }).catch(() => undefined);
                }}
                onRemoveSaved={(id) => {
                  persistSaved(savedRecords.filter((s) => s.id !== id));
                  void fetch(`/api/user-data?kind=saved&id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined);
                }}
                onClearSaved={() => {
                  persistSaved([]);
                  void fetch("/api/user-data?kind=saved", { method: "DELETE" }).catch(() => undefined);
                }}
                onUpdateSavedNote={handleUpdateSavedNote}
                onNotify={showToast}
              />
            ) : (
              <>
                {enrichBanner && (
                  <div className="enrich-banner" style={{ marginBlockEnd: "1rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <strong className="font-mono" style={{ fontSize: "0.9rem", color: "var(--pine)" }}>
                          {enrichBanner.kind.toUpperCase()}: {enrichBanner.value}
                        </strong>
                        {enrichBanner.cached && (
                          <span style={{ fontSize: "0.7rem", fontWeight: 700, padding: "0.1rem 0.45rem", borderRadius: "999px", backgroundColor: "var(--ivory)", border: "1px solid var(--border-paper)" }}>
                            Previous result · $0
                          </span>
                        )}
                      </div>
                      <button type="button" className="paper-btn" onClick={() => setEnrichBanner(null)} style={{ padding: "0.2rem 0.55rem", fontSize: "0.74rem" }}>
                        Close
                      </button>
                    </div>
                    {enrichBanner.loading ? (
                      <span className="font-mono" style={{ fontSize: "0.8rem", color: "var(--slate-muted)" }}>
                        Resolving {enrichBanner.kind} intelligence...
                      </span>
                    ) : enrichBanner.error ? (
                      <span style={{ fontSize: "0.82rem", fontWeight: 600 }}>{enrichBanner.error}</span>
                    ) : enrichBanner.result ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem 1.2rem", fontSize: "0.8rem" }}>
                        {Object.entries(enrichBanner.result).map(([k, v]) => (
                          <span key={k} className="font-mono">
                            <strong style={{ color: "var(--slate-subtle)", textTransform: "uppercase", fontSize: "0.68rem" }}>{k}:</strong>{" "}
                            {typeof v === "object" && v !== null ? JSON.stringify(v) : String(v ?? "—")}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}

                {loading && (
                  <div
                    className="ivory-card"
                    aria-busy="true"
                    style={{ padding: "1.35rem", marginBlockEnd: "1.5rem", display: "grid", gap: "0.75rem" }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="font-mono" style={{ fontSize: "0.78rem", color: "var(--pine)", fontWeight: 600 }}>
                        {batchProgress ? `Running ${batchProgress}...` : "Searching..."}
                      </span>
                      <button type="button" className="paper-btn" onClick={handleCancelSearch}>
                        Stop
                      </button>
                    </div>
                    <div className="skeleton-bar" style={{ blockSize: "14px", inlineSize: "48%" }} />
                    <div className="skeleton-bar" style={{ blockSize: "42px", inlineSize: "100%" }} />
                    <div className="skeleton-bar" style={{ blockSize: "24px", inlineSize: "76%" }} />
                  </div>
                )}

                {!loading && response && intel && (
                  <>
                    <IntelDashboard
                      key={`intel-${responseSeq}`}
                      response={response}
                      precomputedIntel={intel}
                      pivotTrail={pivotTrail}
                      activeHopIdx={activeHopIdx}
                      onSelectHop={(idx) => {
                        const hop = pivotTrail[idx];
                        if (!hop) return;
                        setActiveHopIdx(idx);
                        setResponse(hop.response);
                        setResponseSeq((s) => s + 1);
                      }}
                      onPivotSearch={handlePivotSearch}
                      onExpandLinked={handleExpandLinked}
                      onDecodePan={canPan ? openPanDecoder : undefined}
                      onEnrichEntity={canEnrichAny ? handleScopedEnrich : undefined}
                      maskPii={maskPii}
                    />
                    <ResultsWorkspace
                      key={`res-${responseSeq}`}
                      response={response}
                      onSaveRecord={handleToggleSaved}
                      onPivotSearch={handlePivotSearch}
                      onDecodePan={canPan ? openPanDecoder : undefined}
                      onEnrichEntity={canEnrichAny ? handleScopedEnrich : undefined}
                      onForceRefresh={(q) => void runSearch({ query: q, mode, limit, forceFresh: true })}
                      onNotify={showToast}
                      canExport={canExport}
                      savedIds={savedIds}
                      maskPii={maskPii}
                    />
                  </>
                )}
                <QuickToolsLaunchpad
                  role={sessionRole}
                  allowedOffers={allowedOffers}
                  creditsUsd={creditsUsd}
                  dailyFreeRemaining={dailyFreeRemaining}
                  dailyFreeLimit={dailyFreeLimit}
                />
                {canSearch && (
                  <ResearchAtlas onSelectCategory={handleSelectCategory} onQuickSample={handleQuickSample} />
                )}
              </>
            )}
          </div>
        </main>
      )}

      {toastMsg && (
        <div className="toast-pill" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}

      {showTopBtn && (
        <button
          type="button"
          className="top-fab"
          aria-label="Scroll to top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          <ArrowUpIcon width={14} height={14} />
          <span>Top</span>
        </button>
      )}

      {!isLocked && (
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          onSelectTab={handleSelectTab}
          onQuickSearch={(q) => {
            setIsBatch(false);
            setQueryText(q);
            void runSearch({ query: q, mode: "smart", limit });
          }}
          onToggleMask={() => setMaskPii((p) => !p)}
          maskPii={maskPii}
          hasResults={Boolean(response)}
          onExportCsv={exportCurrentCsv}
          onExportMd={exportCurrentMd}
          onExportCreds={exportCurrentCreds}
          onSetMode={setMode}
          onSetLimit={setLimit}
          showVaultTab={authenticated && sessionRole === "root"}
          canExport={canExport}
          canBatch={canBatch}
          canTools={canTools}
          onLogout={authRequired ? handleLogout : undefined}
        />
      )}

      <SiteFooter
        hideMobileNav={isLocked}
        activeHomeTab={activeTab}
        onHomeTabSelect={handleSelectTab}
        onHomeReset={handleResetHome}
        extraLeftSlot={
          !isLocked && (
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="slate-btn"
                style={{ width: "fit-content", fontSize: "0.72rem", padding: "0.26rem 0.6rem" }}
                onClick={handleResetHome}
              >
                Reset Workspace
              </button>
              {canExport && response && intel && intel.credentialPairs.length > 0 && (
                <button
                  type="button"
                  className="slate-btn"
                  onClick={exportCurrentCreds}
                  style={{ width: "fit-content", padding: "0.26rem 0.6rem", fontSize: "0.72rem" }}
                >
                  Export creds.txt ({intel.credentialPairs.length})
                </button>
              )}
            </div>
          )
        }
      />
    </div>
  );
}
