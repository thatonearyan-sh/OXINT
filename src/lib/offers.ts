/**
 * Shared feature catalog, tiered packages, time passes, API plans, top-up bonus math,
 * and query-scope classification. Contains zero server secrets.
 */

export type OfferId =
  | "email"
  | "phone"
  | "identity"
  | "vehicle"
  | "ip_leak"
  | "composite"
  | "batch"
  | "domain_dns"
  | "bank_post"
  | "pan_decoder"
  | "address_gen"
  | "exports";

export interface OfferDefinition {
  id: OfferId;
  label: string;
  shortDesc: string;
  priceUsd: number;
  category: "search" | "tool" | "utility";
}

export const OFFER_CATALOG: OfferDefinition[] = [
  { id: "email", label: "Email & Domain Leaks", shortDesc: "exact, user@, @domain sweeps", priceUsd: 3, category: "search" },
  { id: "phone", label: "Phone Search", shortDesc: "+country & local variants", priceUsd: 4, category: "search" },
  { id: "identity", label: "Name, Social & ID", shortDesc: "full name, nick, TG/FB/VK/IG, pass", priceUsd: 4, category: "search" },
  { id: "vehicle", label: "VIN & Vehicle Plate", shortDesc: "VIN-17 & license plates", priceUsd: 3, category: "search" },
  { id: "ip_leak", label: "IP Breach & Geo", shortDesc: "IP records + ASN/ISP enrichment", priceUsd: 2, category: "search" },
  { id: "composite", label: "AND Combine", shortDesc: "multi-field combined filters", priceUsd: 3, category: "search" },
  { id: "batch", label: "Batch File Search", shortDesc: "multi-line & UTF-8 .txt/.csv", priceUsd: 5, category: "search" },
  { id: "domain_dns", label: "Domain DNS & RDAP", shortDesc: "A/MX/NS/TXT + registrar", priceUsd: 2, category: "tool" },
  { id: "bank_post", label: "IFSC & Pincode", shortDesc: "RBI branch + India Post lookup", priceUsd: 2, category: "tool" },
  { id: "pan_decoder", label: "PAN Decoder", shortDesc: "PAN structure + batch check", priceUsd: 1, category: "tool" },
  { id: "address_gen", label: "Address Generator", shortDesc: "country, state & city generator", priceUsd: 1, category: "utility" },
  { id: "exports", label: "Data Exports", shortDesc: "CSV, Markdown, JSON & creds.txt", priceUsd: 2, category: "utility" },
];

export const ALL_OFFER_IDS: OfferId[] = OFFER_CATALOG.map((o) => o.id);
export const PAID_ONLY_OFFERS: OfferId[] = ["batch", "exports"];
export const FREE_TIER_OFFERS: OfferId[] = ALL_OFFER_IDS.filter(
  (id) => !PAID_ONLY_OFFERS.includes(id)
);

export type PackagePlanId = "core_9" | "pro_24" | "agency_59";
export type TimePassPlanId = "pass_weekly" | "pass_monthly" | "pass_yearly" | "pass_lifetime";
export type ApiUnlimitedPlanId = "api_1m" | "api_3m" | "api_6m" | "api_1y";

export interface PackagePlanSpec {
  id: PackagePlanId;
  name: string;
  tagline: string;
  priceUsd: number;
  includedCreditsUsd: number;
  dailyFreeLimit: number;
  maxSessions: number;
  maxQueryLimit: number;
  offers: OfferId[];
  popular?: boolean;
}

export interface TimePassPlanSpec {
  id: TimePassPlanId;
  passType: "weekly" | "monthly" | "yearly" | "lifetime";
  name: string;
  durationLabel: string;
  durationDays: number | null;
  priceUsd: number;
  maxSessions: number;
  dailyFairUseLimit: number;
  maxQueryLimit: number;
  maxBatchSize: number;
  bonusCreditsUsd: number;
  freeApiKeySlots: number;
  offers: OfferId[];
  perks: string[];
  popular?: boolean;
  flagship?: boolean;
}

export interface ApiUnlimitedPlanSpec {
  id: ApiUnlimitedPlanId;
  name: string;
  durationLabel: string;
  durationDays: number;
  priceUsd: number;
  popular?: boolean;
}

export const METERED_API_KEY_FEE_USD = 1;
export const MIN_STANDALONE_TOPUP_USD = 5;

export const API_RATE_LIMIT_WINDOWS = {
  perSecond: 3,
  perMinute: 120,
  perHour: 600,
  perDay: 4500,
} as const;

export const PACKAGE_PLANS: PackagePlanSpec[] = [
  {
    id: "core_9",
    name: "Core Recon",
    tagline: "10 daily lookups + starter wallet balance",
    priceUsd: 9,
    includedCreditsUsd: 6,
    dailyFreeLimit: 10,
    maxSessions: 2,
    maxQueryLimit: 500,
    offers: [...FREE_TIER_OFFERS],
  },
  {
    id: "pro_24",
    name: "Investigator Pro",
    tagline: "All 12 modules, 25x Batch & CSV/TXT exports",
    priceUsd: 24,
    includedCreditsUsd: 18,
    dailyFreeLimit: 25,
    maxSessions: 3,
    maxQueryLimit: 1000,
    offers: [...ALL_OFFER_IDS],
    popular: true,
  },
  {
    id: "agency_59",
    name: "Agency Power",
    tagline: "4 devices, 10k result depth & bulk credit pool",
    priceUsd: 59,
    includedCreditsUsd: 45,
    dailyFreeLimit: 60,
    maxSessions: 4,
    maxQueryLimit: 10000,
    offers: [...ALL_OFFER_IDS],
  },
];

export const TIME_PASS_PLANS: TimePassPlanSpec[] = [
  {
    id: "pass_weekly",
    passType: "weekly",
    name: "Weekly Pass",
    durationLabel: "7 Days",
    durationDays: 7,
    priceUsd: 14,
    maxSessions: 2,
    dailyFairUseLimit: 250,
    maxQueryLimit: 500,
    maxBatchSize: 10,
    bonusCreditsUsd: 0,
    freeApiKeySlots: 0,
    offers: [...FREE_TIER_OFFERS, "batch"],
    perks: ["2 devices", "Core lookups + tools", "Batch up to 10 targets", "250 searches/day cap"],
  },
  {
    id: "pass_monthly",
    passType: "monthly",
    name: "Monthly Pro",
    durationLabel: "30 Days",
    durationDays: 30,
    priceUsd: 29,
    maxSessions: 3,
    dailyFairUseLimit: 600,
    maxQueryLimit: 1000,
    maxBatchSize: 25,
    bonusCreditsUsd: 0,
    freeApiKeySlots: 0,
    offers: [...ALL_OFFER_IDS],
    perks: ["3 devices", "All 12 modules", "25x Batch + all exports", "600 searches/day cap"],
  },
  {
    id: "pass_yearly",
    passType: "yearly",
    name: "Yearly Pro",
    durationLabel: "365 Days",
    durationDays: 365,
    priceUsd: 49,
    maxSessions: 4,
    dailyFairUseLimit: 1500,
    maxQueryLimit: 10000,
    maxBatchSize: 25,
    bonusCreditsUsd: 5,
    freeApiKeySlots: 1,
    offers: [...ALL_OFFER_IDS],
    perks: ["4 devices", "All 12 modules + 10k depth", "+$5 wallet balance included", "1 Free API key slot ($1 saved)"],
    popular: true,
  },
  {
    id: "pass_lifetime",
    passType: "lifetime",
    name: "Lifetime Pass",
    durationLabel: "Lifetime",
    durationDays: null,
    priceUsd: 69,
    maxSessions: 5,
    dailyFairUseLimit: 2500,
    maxQueryLimit: 10000,
    maxBatchSize: 25,
    bonusCreditsUsd: 10,
    freeApiKeySlots: 2,
    offers: [...ALL_OFFER_IDS],
    perks: ["5 devices permanently", "All 12 modules + 10k depth", "+$10 wallet balance included", "2 Free API key slots"],
    flagship: true,
  },
];

export const API_UNLIMITED_PLANS: ApiUnlimitedPlanSpec[] = [
  { id: "api_1m", name: "API Unlimited · 1 Month", durationLabel: "1 Month", durationDays: 30, priceUsd: 40 },
  { id: "api_3m", name: "API Unlimited · 3 Months", durationLabel: "3 Months", durationDays: 90, priceUsd: 75, popular: true },
  { id: "api_6m", name: "API Unlimited · 6 Months", durationLabel: "6 Months", durationDays: 180, priceUsd: 129 },
  { id: "api_1y", name: "API Unlimited · 1 Year", durationLabel: "1 Year", durationDays: 365, priceUsd: 199 },
];

export function getPackagePlan(id?: string | null): PackagePlanSpec | null {
  return PACKAGE_PLANS.find((p) => p.id === id) || null;
}

export function getTimePassPlan(id?: string | null): TimePassPlanSpec | null {
  return TIME_PASS_PLANS.find((p) => p.id === id) || null;
}

export function getApiUnlimitedPlan(id?: string | null): ApiUnlimitedPlanSpec | null {
  return API_UNLIMITED_PLANS.find((p) => p.id === id) || null;
}

export function creditsToApproxSearches(creditsUsd: number): number {
  if (!Number.isFinite(creditsUsd) || creditsUsd <= 0) return 0;
  return Math.floor((creditsUsd / 10) * 750);
}

/** Progressive bonus credit table ($5 min for bonuses: +$0.50 on $5-$14.99, +10% on $15+). */
export function computeTopupBonus(depositUsd: number): {
  depositUsd: number;
  bonusUsd: number;
  totalCreditedUsd: number;
  bonusLabel: string;
} {
  const clean = Number.isFinite(depositUsd) && depositUsd > 0 ? Math.round(depositUsd * 100) / 100 : 0;
  if (clean < 5) {
    return { depositUsd: clean, bonusUsd: 0, totalCreditedUsd: clean, bonusLabel: "No bonus under $5" };
  }
  if (clean < 15) {
    const bonusUsd = 0.5;
    return {
      depositUsd: clean,
      bonusUsd,
      totalCreditedUsd: Math.round((clean + bonusUsd) * 100) / 100,
      bonusLabel: "+$0.50 bonus",
    };
  }
  const bonusUsd = Math.round(clean * 0.1 * 100) / 100;
  return {
    depositUsd: clean,
    bonusUsd,
    totalCreditedUsd: Math.round((clean + bonusUsd) * 100) / 100,
    bonusLabel: "+10% bonus",
  };
}

const OFFER_PRICE_MAP = new Map<OfferId, number>(OFFER_CATALOG.map((o) => [o.id, o.priceUsd]));
const VALID_OFFER_SET = new Set<string>(ALL_OFFER_IDS);

export function sanitizeOffers(raw: unknown): OfferId[] {
  if (!Array.isArray(raw)) return [];
  const out: OfferId[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string" && VALID_OFFER_SET.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as OfferId);
    }
  }
  return out;
}

export function computeOffersTotalUsd(offers: OfferId[], extraAmountUsd = 0): number {
  const unique = sanitizeOffers(offers);
  const offersSum = unique.reduce((sum, id) => sum + (OFFER_PRICE_MAP.get(id) ?? 0), 0);
  const extra = Number.isFinite(extraAmountUsd) && extraAmountUsd > 0 ? Math.min(5000, extraAmountUsd) : 0;
  return Math.round((offersSum + extra) * 100) / 100;
}

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const PHONE_RE = /^\+?[\d\s().-]{7,20}$/;
const PURE_DIGITS_RE = /^\d+$/;
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/i;
const DATE_RE = /^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}$/;
const PLATE_RE = /^[A-ZА-Я]{1,3}\d{2,4}[A-ZА-Я]{1,4}\d{0,4}$/i;

function isPhoneToken(token: string): boolean {
  if (!PHONE_RE.test(token)) return false;
  if (PURE_DIGITS_RE.test(token)) {
    return token.length >= 10 && token.length <= 15;
  }
  const digits = token.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

/** Determine which offer scope(s) are required to run a given single search target. */
export function classifySingleQueryOffer(raw: string): OfferId {
  const q = raw.trim();
  if (!q) return "identity";
  if (IPV4_RE.test(q)) return "ip_leak";
  if (q.includes("@")) return "email";
  if (isPhoneToken(q)) return "phone";
  if (VIN_RE.test(q) || PLATE_RE.test(q.replace(/[-\s]/g, ""))) return "vehicle";

  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2) {
    const hasMixedStructuredToken = tokens.some(
      (t) =>
        t.includes("@") ||
        IPV4_RE.test(t) ||
        DATE_RE.test(t) ||
        isPhoneToken(t) ||
        /\d{4,}/.test(t)
    );
    if (hasMixedStructuredToken) return "composite";
    return "identity";
  }

  return "identity";
}

/** Return unique set of required offers across a single query or batch array. */
export function classifyRequiredOffers(query: string | string[]): OfferId[] {
  const needed = new Set<OfferId>();
  if (Array.isArray(query)) {
    const clean = query.map((s) => s.trim()).filter(Boolean);
    if (clean.length > 1) needed.add("batch");
    for (const item of clean) {
      needed.add(classifySingleQueryOffer(item));
    }
  } else {
    needed.add(classifySingleQueryOffer(query));
  }
  return Array.from(needed);
}
