import type { EstimateItem, QueryMode } from "./types.ts";

const DATE_RE = /^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}$/;
const PURE_NUM_RE = /^\d+$/;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const PHONE_LIKE_RE = /^\+?[\d\s()-]{7,20}$/;
const PURE_ALPHA_WORD_RE = /^\p{L}[\p{L}'-]*$/u;

/** Clamp search limit to LeakOSINT's supported [100, 10000] range. */
export function clampLimit(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return 100;
  return Math.max(100, Math.min(10000, Math.round(limit)));
}

/** Normalize language code (default "en"). */
export function normalizeLang(lang?: string): string {
  const clean = (lang || "en").trim().toLowerCase();
  return /^[a-z]{2}(-[a-z]{2})?$/.test(clean) ? clean : "en";
}

/** Parse string or string[] into clean non-empty trimmed unique queries (capped at max). */
export function parseBatchInput(input: string | string[], max: number = 25): string[] {
  const rawList = Array.isArray(input) ? input : [input];
  const cleaned: string[] = [];
  const seen = new Set<string>();

  for (const entry of rawList) {
    if (typeof entry !== "string") continue;
    const item = entry.trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    cleaned.push(item);
    if (max > 0 && cleaned.length >= max) break;
  }

  return cleaned;
}

/** Generate simultaneous phone format variations (+code, bare country code, local 10-digit / 8-prefix). */
export function buildPhoneVariants(raw: string): string[] {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 7) return [raw.trim()];
  const out = new Set<string>();
  const trimmed = raw.trim();
  if (trimmed) out.add(trimmed.replace(/[\s()-]/g, ""));
  out.add(`+${digits}`);
  out.add(digits);

  // India (+91 / 91 / 10-digit) & Russia (+7 / 7 / 8) conventions
  if (digits.length === 10) {
    out.add(`+91${digits}`);
    out.add(`91${digits}`);
    out.add(`+7${digits}`);
    out.add(`7${digits}`);
    out.add(`8${digits}`);
  } else if (digits.length === 12 && digits.startsWith("91")) {
    out.add(digits.slice(2));
  } else if (digits.length === 11 && (digits.startsWith("7") || digits.startsWith("8"))) {
    const tail = digits.slice(1);
    out.add(`+7${tail}`);
    out.add(`7${tail}`);
    out.add(`8${tail}`);
  }
  return Array.from(out);
}

/** Expand an email to simultaneously search its local prefix across all domains (`user@`). */
export function buildEmailVariants(raw: string): string[] {
  const clean = raw.trim().toLowerCase();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return [clean];
  const local = clean.slice(0, atIdx);
  return [clean, `${local}@`];
}

/**
 * Apply query formatting mode before sending upstream.
 * Preserves composite AND queries (tokens with digits, dates, IPs, emails, handles, or 4+ words)
 * so LeakOSINT can correlate multiple fields together instead of treating them as one literal string.
 */
export function formatQuery(raw: string, mode: QueryMode = "smart"): string {
  const trimmed = raw.trim();
  if (!trimmed || mode === "raw") return trimmed;
  if (IPV4_RE.test(trimmed)) return trimmed;

  // Normalize phone formatting when the entire query looks like a single phone number
  if (!trimmed.includes("\n") && PHONE_LIKE_RE.test(trimmed)) {
    const hasPlus = trimmed.startsWith("+");
    const digits = trimmed.replace(/\D/g, "");
    return hasPlus ? `+${digits}` : digits;
  }

  const hasNewline = trimmed.includes("\n");
  const alreadyQuoted = trimmed.startsWith('"') && trimmed.endsWith('"');
  const hasWhitespace = /\s+/.test(trimmed);

  // Explicit exact mode wraps single-line phrases in quotes
  if (mode === "exact" && !hasNewline && hasWhitespace && !alreadyQuoted) {
    return `"${trimmed.replace(/\s+/g, " ")}"`;
  }

  // Smart mode ONLY auto-quotes pure alphabetic 2-3 word full names (never composite queries with digits/dates/IPs/cities)
  if (mode === "smart" && !hasNewline && hasWhitespace && !alreadyQuoted) {
    const collapsed = trimmed.replace(/\s+/g, " ");
    const parts = collapsed.split(" ");
    const isPureName =
      parts.length >= 2 &&
      parts.length <= 3 &&
      parts.every((p) => PURE_ALPHA_WORD_RE.test(p));
    if (isPureName) {
      return `"${collapsed}"`;
    }
    return collapsed;
  }

  return trimmed;
}

/**
 * Count effective LeakOSINT search words:
 * - Quoted phrases count as 1 term
 * - Dates, strings < 4 chars, and numbers < 6 digits are excluded
 */
export function countEffectiveWords(query: string): number {
  const tokens: string[] = [];
  let remainder = query;

  // Extract double-quoted phrases as 1 term each
  remainder = remainder.replace(/"([^"]+)"/g, (_, inner: string) => {
    if (inner.trim()) tokens.push(inner.trim());
    return " ";
  });

  for (const part of remainder.split(/\s+/)) {
    const clean = part.trim();
    if (!clean) continue;
    if (DATE_RE.test(clean)) continue;
    if (PURE_NUM_RE.test(clean)) {
      if (clean.length >= 6) tokens.push(clean);
      continue;
    }
    if (clean.length >= 4) tokens.push(clean);
  }

  return Math.max(1, tokens.length);
}

/** Map effective word count to documented LeakOSINT complexity multiplier. */
export function wordCountToComplexity(words: number): number {
  if (words <= 1) return 1;
  if (words === 2) return 5;
  if (words === 3) return 16;
  return 40;
}

/** Retail search multiplier so $10.00 = 750 standard limit-100 searches ($0.013333 each vs $0.003 base). */
export const RETAIL_COST_MULTIPLIER = 40 / 9;

/** Documented LeakOSINT pricing formula: 0.0002 * (5 + sqrt(limit * complexity)). */
export function calculateQueryCostUsd(limit: number, complexity: number): number {
  const raw = 0.0002 * (5 + Math.sqrt(limit * complexity));
  return Math.round(raw * 1_000_000) / 1_000_000;
}

/** Convert base upstream cost to retail client USD billing (750 standard searches per $10). */
export function toRetailCostUsd(baseCostUsd: number): number {
  if (!Number.isFinite(baseCostUsd) || baseCostUsd <= 0) return 0;
  return Math.round(baseCostUsd * RETAIL_COST_MULTIPLIER * 1_000_000) / 1_000_000;
}

/** Estimate retail credit cost in USD for a query given limit and search mode. */
export function estimateRetailQueryCostUsd(
  raw: string,
  limit: number,
  mode: QueryMode = "smart"
): number {
  const item = estimateQuery(raw, limit, mode);
  return toRetailCostUsd(item.estimatedCostUsd);
}

/** Estimate upstream cost and potential savings from quoting multi-word phrases. */
export function estimateQuery(raw: string, limit: number, mode: QueryMode = "smart"): EstimateItem {
  const effectiveQuery = formatQuery(raw, mode);
  const rawWords = countEffectiveWords(raw.trim());
  const effectiveWords = countEffectiveWords(effectiveQuery);
  const rawComplexity = wordCountToComplexity(rawWords);
  const effectiveComplexity = wordCountToComplexity(effectiveWords);

  const estimatedCostUsd = calculateQueryCostUsd(limit, effectiveComplexity);
  const unquotedCost = calculateQueryCostUsd(limit, rawComplexity);
  const quotedCostUsd = calculateQueryCostUsd(limit, 1);

  const potentialSavingsUsd =
    mode === "raw"
      ? Math.max(0, Math.round((unquotedCost - quotedCostUsd) * 1_000_000) / 1_000_000)
      : Math.max(0, Math.round((unquotedCost - estimatedCostUsd) * 1_000_000) / 1_000_000);

  return {
    raw: raw.trim(),
    effectiveQuery,
    wordCount: effectiveWords,
    complexity: effectiveComplexity,
    estimatedCostUsd,
    quotedCostUsd,
    potentialSavingsUsd,
  };
}
