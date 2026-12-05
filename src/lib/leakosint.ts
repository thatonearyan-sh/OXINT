import { getCachedResult, makeCacheKey, setCachedResult } from "./cache.ts";
import { clampLimit, formatQuery, normalizeLang, parseBatchInput } from "./query.ts";
import type {
  KeyMode,
  NormalizedDatabaseResult,
  NormalizedQueryResult,
  QueryMode,
  SearchApiResponse,
} from "./types.ts";
import {
  normalizeChannelPolicy,
  recordUpstreamTelemetry,
  type UpstreamChannel,
  type UpstreamChannelPolicy,
} from "./upstream-health.ts";

const UPSTREAM_URL = "https://leakosintapi.com/";

interface UpstreamDbBlock {
  Data?: Record<string, unknown>[];
  InfoLeak?: string;
  NumOfResults?: number;
}

interface UpstreamSingleResponse {
  List?: Record<string, UpstreamDbBlock>;
  NumOfDatabase?: number;
  NumOfResults?: number;
  price?: number;
  "search time"?: number;
  free_requests_left?: number;
  remaining_balance?: number;
  balance?: number;
  Error?: string;
  "Error code"?: string;
}

interface UpstreamBatchResponse {
  count_request?: number;
  data?: UpstreamSingleResponse[];
  "total time search"?: number;
  Error?: string;
  "Error code"?: string;
}

export class LeakOsintError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status: number = 502, code: string = "UPSTREAM_ERROR") {
    super(message);
    this.name = "LeakOsintError";
    this.status = status;
    this.code = code;
  }
}

let __rrCursor = 0;

export function resolveUpstreamCandidates(
  policy: UpstreamChannelPolicy = "auto",
  requested?: KeyMode
): Array<{ token: string; keyMode: KeyMode }> {
  const personal = (process.env.LEAKOSINT_API_TOKEN || "").trim();
  const app = (process.env.LEAKOSINT_APP_TOKEN || "").trim();
  const effective = policy === "auto" && requested ? requested : normalizeChannelPolicy(policy);

  const pairs: Partial<Record<UpstreamChannel, { token: string; keyMode: KeyMode }>> = {
    ...(app ? { app: { token: app, keyMode: "app" } } : {}),
    ...(personal ? { personal: { token: personal, keyMode: "personal" } } : {}),
  };

  if (effective === "app") {
    if (!pairs.app) throw new LeakOsintError("Secondary lookup channel is unavailable.", 500, "MISSING_KEY");
    return [pairs.app];
  }
  if (effective === "personal") {
    const out = [pairs.personal, pairs.app].filter((v): v is { token: string; keyMode: KeyMode } => Boolean(v));
    if (!out.length) throw new LeakOsintError("Search service is temporarily unavailable.", 500, "MISSING_KEY");
    return out;
  }
  if (effective === "round_robin") {
    const order: UpstreamChannel[] = __rrCursor++ % 2 === 0 ? ["app", "personal"] : ["personal", "app"];
    const out = order.map((c) => pairs[c]).filter((v): v is { token: string; keyMode: KeyMode } => Boolean(v));
    if (!out.length) throw new LeakOsintError("Search service is temporarily unavailable.", 500, "MISSING_KEY");
    return out;
  }
  // "auto": prefer high-capacity App key first, fail over seamlessly to Primary API key
  const out = [pairs.app, pairs.personal].filter((v): v is { token: string; keyMode: KeyMode } => Boolean(v));
  if (!out.length) throw new LeakOsintError("Search service is temporarily unavailable.", 500, "MISSING_KEY");
  return out;
}

function shouldFailoverUpstream(err: unknown): boolean {
  return (
    err instanceof LeakOsintError &&
    ["RATE_LIMITED", "IP_BLOCKED", "INSUFFICIENT_BALANCE", "UPSTREAM_502", "UPSTREAM_TIMEOUT", "UPSTREAM_HTTP_ERROR", "UPSTREAM_BAD_JSON"].includes(
      err.code
    )
  );
}

export async function probeUpstreamChannel(channel: UpstreamChannel) {
  const token = ((channel === "app" ? process.env.LEAKOSINT_APP_TOKEN : process.env.LEAKOSINT_API_TOKEN) || "").trim();
  if (!token) throw new LeakOsintError("Channel token not configured.", 400, "MISSING_KEY");
  const started = Date.now();
  const blocks = await callUpstreamOnce(token, ["oxint_health_probe_00"], 100, "en");
  const block = blocks[0];
  const balanceUsd = typeof block?.remaining_balance === "number" ? block.remaining_balance : typeof block?.balance === "number" ? block.balance : null;
  const freeLeft = typeof block?.free_requests_left === "number" ? block.free_requests_left : null;
  const priceUsd = typeof block?.price === "number" ? block.price : null;
  await recordUpstreamTelemetry({
    channel,
    ok: true,
    balanceUsd,
    freeRequestsLeft: freeLeft,
    priceUsd,
    latencyMs: Date.now() - started,
  });
  return { channel, balanceUsd, freeRequestsLeft: freeLeft, priceUsd };
}

function mapUpstreamError(rawMessage: string): LeakOsintError {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("too many queries") || lower.includes("5 minutes")) {
    return new LeakOsintError(
      "Search engine is handling high volume right now. Please retry shortly.",
      429,
      "RATE_LIMITED"
    );
  }
  if (lower.includes("ip has been blocked")) {
    return new LeakOsintError(
      "Search route is temporarily busy. Please retry shortly.",
      429,
      "IP_BLOCKED"
    );
  }
  if (lower.includes("недостаточно денег") || lower.includes("balance") || lower.includes("money")) {
    return new LeakOsintError("Search service capacity is temporarily unavailable.", 503, "INSUFFICIENT_BALANCE");
  }
  return new LeakOsintError("Search service could not complete this lookup. Please retry shortly.", 502, "UPSTREAM_ERROR");
}

function normalizeSingleBlock(
  query: string,
  effectiveQuery: string,
  raw: UpstreamSingleResponse
): NormalizedQueryResult {
  const list = raw.List || {};
  const databases: NormalizedDatabaseResult[] = [];
  let isEmpty = false;

  for (const [dbName, block] of Object.entries(list)) {
    if (dbName === "No results found") {
      isEmpty = true;
      continue;
    }
    const rawRecords = Array.isArray(block?.Data) ? block.Data : [];
    const records: Record<string, string>[] = rawRecords.map((row) => {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(row || {})) {
        if (v === null || v === undefined) continue;
        clean[k] = typeof v === "string" ? v : String(v);
      }
      return clean;
    });
    databases.push({
      database: dbName,
      infoLeak: block?.InfoLeak || "",
      count: block?.NumOfResults ?? records.length,
      records,
    });
  }

  if (databases.length === 0) isEmpty = true;

  const price = typeof raw.price === "number" ? raw.price : 0;
  return {
    query,
    effectiveQuery,
    totalDatabases: databases.length,
    totalResults: isEmpty ? 0 : (raw.NumOfResults ?? databases.reduce((acc, d) => acc + d.count, 0)),
    upstreamPriceUsd: price,
    billedCostUsd: price,
    searchTimeSec: typeof raw["search time"] === "number" ? raw["search time"] : 0,
    cached: false,
    empty: isEmpty,
    databases,
  };
}

async function callUpstreamOnce(
  token: string,
  effectiveQueries: string[],
  limit: number,
  lang: string
): Promise<UpstreamSingleResponse[] & { totalTime?: number }> {
  const payload = {
    token,
    request: effectiveQueries.length === 1 ? effectiveQueries[0] : effectiveQueries,
    limit,
    lang,
    type: "json",
  };

  let res: Response;
  try {
    res = await fetch(UPSTREAM_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(22_000),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error contacting upstream";
    throw new LeakOsintError(msg, 504, "UPSTREAM_TIMEOUT");
  }

  if (res.status === 502 || res.status === 503) {
    throw new LeakOsintError(`Upstream returned ${res.status} (temporarily unavailable).`, 502, "UPSTREAM_502");
  }
  if (res.status === 501) {
    throw new LeakOsintError("Upstream rejected payload encoding (501).", 500, "UPSTREAM_501");
  }
  if (!res.ok) {
    throw new LeakOsintError(`Upstream returned HTTP ${res.status}.`, 502, "UPSTREAM_HTTP_ERROR");
  }

  const rawText = await res.text();
  let data: UpstreamSingleResponse & UpstreamBatchResponse;
  try {
    data = JSON.parse(rawText) as UpstreamSingleResponse & UpstreamBatchResponse;
  } catch {
    throw new LeakOsintError("Upstream returned invalid non-JSON payload.", 502, "UPSTREAM_BAD_JSON");
  }

  if (data.Error) throw mapUpstreamError(data.Error);
  if (data["Error code"]) throw mapUpstreamError(data["Error code"]);

  if (Array.isArray(data.data)) {
    const out = data.data as UpstreamSingleResponse[] & { totalTime?: number };
    out.totalTime = data["total time search"];
    return out;
  }

  const out = [data] as UpstreamSingleResponse[] & { totalTime?: number };
  out.totalTime = data["search time"];
  return out;
}

async function callUpstream(
  token: string,
  effectiveQueries: string[],
  limit: number,
  lang: string,
  allowRetry = true
): Promise<UpstreamSingleResponse[] & { totalTime?: number }> {
  try {
    return await callUpstreamOnce(token, effectiveQueries, limit, lang);
  } catch (err) {
    const retryable =
      err instanceof LeakOsintError &&
      (err.code === "UPSTREAM_502" || err.code === "UPSTREAM_TIMEOUT" || err.code === "UPSTREAM_BAD_JSON");
    if (!retryable || !allowRetry) throw err;
    await new Promise((resolve) => setTimeout(resolve, 650));
    return callUpstreamOnce(token, effectiveQueries, limit, lang);
  }
}

/** Deterministic sandbox response (0 upstream spend) for developer sandbox keys. */
export function buildSandboxSearchResponse(options: {
  query: string | string[];
  limit?: number;
  mode?: QueryMode;
}): SearchApiResponse {
  const rawQueries = parseBatchInput(options.query);
  const mode: QueryMode = options.mode || "smart";
  const results: NormalizedQueryResult[] = rawQueries.map((q) => ({
    query: q,
    effectiveQuery: formatQuery(q, mode),
    totalDatabases: 1,
    totalResults: 1,
    upstreamPriceUsd: 0,
    billedCostUsd: 0,
    searchTimeSec: 0.01,
    cached: false,
    empty: false,
    databases: [
      {
        database: "OXINT Sandbox Index",
        infoLeak: "Deterministic developer sandbox record (0 live upstream calls).",
        count: 1,
        records: [{ target: q, sampleField: "sandbox_verified", mode, limit: String(clampLimit(options.limit)) }],
      },
    ],
  }));
  return { ok: true, count: results.length, results, totalCostUsd: 0, totalTimeSec: 0.01, cacheHits: 0, keyMode: "personal" };
}

/** Execute single or batch search with transparent cache hit stitching & smart dual-channel failover. */
export async function executeOsintSearch(options: {
  query: string | string[];
  limit?: number;
  lang?: string;
  mode?: QueryMode;
  keyMode?: KeyMode;
  channelPolicy?: UpstreamChannelPolicy;
  bypassCache?: boolean;
  noStoreCache?: boolean;
  onAfter?: (task: () => Promise<void>) => void;
}): Promise<SearchApiResponse> {
  const rawQueries = parseBatchInput(options.query);
  if (rawQueries.length === 0) {
    throw new LeakOsintError("Query cannot be empty.", 400, "EMPTY_QUERY");
  }

  const limit = clampLimit(options.limit);
  const lang = normalizeLang(options.lang);
  const mode: QueryMode = options.mode || "smart";
  const candidates = resolveUpstreamCandidates(options.channelPolicy, options.keyMode);
  let activeMode: KeyMode = candidates[0].keyMode;

  const effectiveQueries = rawQueries.map((q) => formatQuery(q, mode));
  const cacheKeys = effectiveQueries.map((eq) => makeCacheKey(eq, limit, lang));

  const results: (NormalizedQueryResult | null)[] = new Array(rawQueries.length).fill(null);
  const missIndices: number[] = [];
  let cacheHits = 0;

  if (!options.bypassCache && !options.noStoreCache) {
    const cachedChecks = await Promise.all(cacheKeys.map((key) => getCachedResult(key)));
    cachedChecks.forEach((hit, idx) => {
      if (hit) {
        results[idx] = { ...hit, query: rawQueries[idx] };
        cacheHits += 1;
      } else {
        missIndices.push(idx);
      }
    });
  } else {
    rawQueries.forEach((_, idx) => missIndices.push(idx));
  }

  let freeRequestsLeft: number | undefined;
  let appBalance: number | undefined;
  let upstreamTotalTime = 0;

  if (missIndices.length > 0) {
    const missQueries = missIndices.map((idx) => effectiveQueries[idx]);
    let upstreamBlocks: (UpstreamSingleResponse[] & { totalTime?: number }) | undefined;
    let lastErr: unknown;
    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const candidate = candidates[cIdx];
      const attemptStart = Date.now();
      try {
        const blocks = await callUpstream(candidate.token, missQueries, limit, lang, !options.noStoreCache);
        const firstErrorBlock = blocks.find((b) => b && (b.Error || b["Error code"]));
        if (firstErrorBlock?.Error) throw mapUpstreamError(firstErrorBlock.Error);
        if (firstErrorBlock?.["Error code"]) throw mapUpstreamError(firstErrorBlock["Error code"]);
        upstreamBlocks = blocks;
        activeMode = candidate.keyMode;
        const lastBlock = blocks[blocks.length - 1];
        const liveBal = typeof lastBlock?.remaining_balance === "number" ? lastBlock.remaining_balance : typeof lastBlock?.balance === "number" ? lastBlock.balance : null;
        const telemetryTask = () =>
          recordUpstreamTelemetry({
            channel: candidate.keyMode,
            ok: true,
            balanceUsd: liveBal,
            freeRequestsLeft: typeof lastBlock?.free_requests_left === "number" ? lastBlock.free_requests_left : null,
            priceUsd: typeof lastBlock?.price === "number" ? lastBlock.price : null,
            latencyMs: Date.now() - attemptStart,
            failover: cIdx > 0,
          });
        if (options.onAfter) options.onAfter(telemetryTask);
        else void telemetryTask();
        break;
      } catch (err) {
        lastErr = err;
        const errCode = err instanceof LeakOsintError ? err.code : "UPSTREAM_ERROR";
        const errTask = () =>
          recordUpstreamTelemetry({
            channel: candidate.keyMode,
            ok: false,
            latencyMs: Date.now() - attemptStart,
            errorCode: errCode,
          });
        if (options.onAfter) options.onAfter(errTask);
        else void errTask();
        if (!options.noStoreCache && cIdx + 1 < candidates.length && shouldFailoverUpstream(err)) continue;
        throw err;
      }
    }
    if (!upstreamBlocks) throw lastErr instanceof Error ? lastErr : new LeakOsintError("Lookup failed.", 502);
    upstreamTotalTime = upstreamBlocks.totalTime || 0;

    const pendingWrites: Promise<void>[] = [];
    missIndices.forEach((origIdx, upIdx) => {
      const block = upstreamBlocks[upIdx];
      if (!block) {
        throw new LeakOsintError("Incomplete batch response from upstream.", 502, "INCOMPLETE_BATCH");
      }

      if (typeof block.free_requests_left === "number") {
        freeRequestsLeft = block.free_requests_left;
      }
      if (typeof block.remaining_balance === "number") {
        appBalance = block.remaining_balance;
      } else if (typeof block.balance === "number") {
        appBalance = block.balance;
      }

      const normalized = normalizeSingleBlock(
        rawQueries[origIdx],
        effectiveQueries[origIdx],
        block
      );
      results[origIdx] = normalized;
      if (!options.noStoreCache) pendingWrites.push(setCachedResult(cacheKeys[origIdx], normalized));
    });

    if (pendingWrites.length > 0) {
      const flush = async () => {
        await Promise.allSettled(pendingWrites);
      };
      if (options.onAfter) {
        options.onAfter(flush);
      } else {
        void flush();
      }
    }
  }

  const finalResults = results.filter((r): r is NormalizedQueryResult => r !== null);
  const totalCostUsd =
    Math.round(finalResults.reduce((acc, r) => acc + r.billedCostUsd, 0) * 1_000_000) / 1_000_000;
  const totalTimeSec =
    upstreamTotalTime > 0
      ? upstreamTotalTime
      : Math.round(finalResults.reduce((acc, r) => acc + r.searchTimeSec, 0) * 1000) / 1000;

  return {
    ok: true,
    count: finalResults.length,
    results: finalResults,
    totalCostUsd,
    totalTimeSec,
    cacheHits,
    keyMode: activeMode,
    ...(freeRequestsLeft !== undefined ? { freeRequestsLeft } : {}),
    ...(appBalance !== undefined ? { appBalance } : {}),
  };
}
