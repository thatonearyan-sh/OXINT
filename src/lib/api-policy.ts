import { isIP } from "node:net";
import { invalid } from "./api-http.ts";
import { normalizeChannelPolicy, type UpstreamChannelPolicy } from "./upstream-health.ts";

function address(raw: string) {
  const family = isIP(raw);
  if (!family || raw.includes("%")) invalid("Provide a valid IPv4 or IPv6 address.");
  const text = family === 4 ? raw : new URL("http://[" + raw + "]").hostname.slice(1, -1);
  const bits = family === 4 ? 32 : 128;
  if (family === 4) {
    const value = text.split(".").reduce((n, part) => (n << 8n) + BigInt(part), 0n);
    return { text, bits, value };
  }
  const [left, right] = text.split("::");
  const prefix = left ? left.split(":") : [];
  const suffix = right ? right.split(":") : [];
  const groups = [...prefix, ...Array(8 - prefix.length - suffix.length).fill("0"), ...suffix];
  return { text, bits, value: BigInt("0x" + groups.map(s => s.padStart(4, "0")).join("")) };
}

function range(raw: string) {
  const parts = raw.trim().split("/");
  const ip = address(parts[0]);
  if (parts.length > 2 || (parts.length === 2 && !/^(0|[1-9]\d{0,2})$/.test(parts[1]))) invalid("Invalid CIDR prefix.");
  const prefix = parts.length === 2 ? Number(parts[1]) : ip.bits;
  if (prefix > ip.bits) invalid("Invalid CIDR prefix.");
  return { ...ip, shift: BigInt(ip.bits - prefix), normalized: ip.text + (parts.length === 2 ? "/" + prefix : "") };
}

export function ipAllowed(raw: string, rules?: string[]) {
  if (!rules?.length) return true;
  try {
    const ip = address(raw);
    return rules.some(rule => {
      const net = range(rule);
      return net.bits === ip.bits && (net.value >> net.shift) === (ip.value >> net.shift);
    });
  } catch { return false; }
}

export function normalizedOrigin(raw: string, referer = false) {
  if (!/^https?:\/\//i.test(raw) || (!referer && !/^https?:\/\/[^/?#]+\/?$/i.test(raw))) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || /[\\\s]/.test(raw)) return null;
  if (!referer && (url.pathname !== "/" || /[?#]/.test(raw))) return null;
  return url.origin;
}

export function originAllowed(headers: Headers, allowed?: string[]) {
  if (!allowed?.length) return true;
  const origin = headers.get("origin");
  const normalized = origin !== null ? normalizedOrigin(origin) : normalizedOrigin(headers.get("referer") || "", true);
  return normalized !== null && allowed.includes(normalized);
}

function rules(value: unknown, normalize: (s: string) => string | null) {
  if (!Array.isArray(value) || value.length > 64) invalid("Provide a list of up to 64 rules.");
  return [...new Set(value.map(entry => {
    if (typeof entry !== "string" || entry.length > 512) invalid("Invalid policy rule.");
    return normalize(entry.trim()) ?? invalid("Provide a valid web origin.");
  }))];
}

export interface KeyRateLimits {
  perSecond?: number;
  perMinute?: number;
  perHour?: number;
  perDay?: number;
}
export type KeyWalletMode = "standalone" | "owner" | "unlimited";
export type KeyStatusValue = "active" | "paused" | "suspended" | "revoked";

export interface KeyPolicy { allowedIps?: string[]; allowedOrigins?: string[]; monthlySpendLimitUsd?: number | null }

export interface ComposableKeyRules {
  walletMode?: KeyWalletMode;
  creditBalanceUsd?: number | null;
  adjustCreditsUsd?: number;
  lifetimeSpendLimitUsd?: number | null;
  dailyRequestLimit?: number | null;
  maxTotalRequests?: number | null;
  maxQueryLimit?: number | null;
  maxBatchSize?: number | null;
  priceMultiplier?: number;
  allowCacheBypass?: boolean;
  sandboxMode?: boolean;
  upstreamChannel?: UpstreamChannelPolicy;
  customRateLimits?: KeyRateLimits | null;
  status?: KeyStatusValue;
  statusReason?: string | null;
  startsAt?: Date | null;
  slidingDurationDays?: number | null;
}

function usdAmount(value: unknown, field: string, allowNegative = false) {
  if (typeof value !== "number" || !Number.isFinite(value) || value > 1e7 || (!allowNegative && value < 0) || value < -1e7 || Number(value.toFixed(6)) !== value) {
    invalid(`${field} must be a finite USD amount with up to six decimal places.`);
  }
  return value;
}

function nullableUsd(value: unknown, field: string) {
  return value === null ? null : usdAmount(value, field, false);
}

function nullableInt(value: unknown, min: number, max: number, field: string) {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    invalid(`${field} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function nullableIsoDate(value: unknown, field: string) {
  if (value === null) return null;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) invalid(`Provide a valid ISO date for ${field}.`);
  return new Date(value);
}

export function parseRateLimits(value: unknown): KeyRateLimits | null {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("customRateLimits must be an object or null.");
  const raw = value as Record<string, unknown>;
  const out: KeyRateLimits = {};
  if (raw.perSecond !== undefined) out.perSecond = nullableInt(raw.perSecond, 1, 50, "perSecond") ?? undefined;
  if (raw.perMinute !== undefined) out.perMinute = nullableInt(raw.perMinute, 1, 3000, "perMinute") ?? undefined;
  if (raw.perHour !== undefined) out.perHour = nullableInt(raw.perHour, 1, 50000, "perHour") ?? undefined;
  if (raw.perDay !== undefined) out.perDay = nullableInt(raw.perDay, 1, 500000, "perDay") ?? undefined;
  return Object.keys(out).length ? out : null;
}

export function parsePolicy(body: Record<string, unknown>): KeyPolicy {
  const policy: KeyPolicy = {};
  if ("allowedIps" in body) policy.allowedIps = rules(body.allowedIps, raw => range(raw).normalized);
  if ("allowedOrigins" in body) policy.allowedOrigins = rules(body.allowedOrigins, raw => normalizedOrigin(raw));
  if ("monthlySpendLimitUsd" in body) {
    const n = body.monthlySpendLimitUsd;
    if (n !== null && (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1e7 || Number(n.toFixed(6)) !== n)) invalid("Enter a monthly limit between 0 and 10000000 USD with up to six decimal places.");
    policy.monthlySpendLimitUsd = n;
  }
  return policy;
}

export function parseRootKeyRules(body: Record<string, unknown>): ComposableKeyRules {
  const out: ComposableKeyRules = {};
  if ("walletMode" in body) {
    if (body.walletMode !== "standalone" && body.walletMode !== "owner" && body.walletMode !== "unlimited") invalid("Invalid walletMode.");
    out.walletMode = body.walletMode;
  }
  if ("creditBalanceUsd" in body) out.creditBalanceUsd = nullableUsd(body.creditBalanceUsd, "creditBalanceUsd");
  if ("adjustCreditsUsd" in body && body.adjustCreditsUsd !== undefined) out.adjustCreditsUsd = usdAmount(body.adjustCreditsUsd, "adjustCreditsUsd", true);
  if ("lifetimeSpendLimitUsd" in body) out.lifetimeSpendLimitUsd = nullableUsd(body.lifetimeSpendLimitUsd, "lifetimeSpendLimitUsd");
  if ("dailyRequestLimit" in body) out.dailyRequestLimit = nullableInt(body.dailyRequestLimit, 1, 1_000_000, "dailyRequestLimit");
  if ("maxTotalRequests" in body) out.maxTotalRequests = nullableInt(body.maxTotalRequests, 1, 100_000_000, "maxTotalRequests");
  if ("maxQueryLimit" in body) out.maxQueryLimit = nullableInt(body.maxQueryLimit, 100, 10_000, "maxQueryLimit");
  if ("maxBatchSize" in body) out.maxBatchSize = nullableInt(body.maxBatchSize, 1, 25, "maxBatchSize");
  if ("priceMultiplier" in body && body.priceMultiplier !== undefined) {
    const m = body.priceMultiplier;
    if (typeof m !== "number" || !Number.isFinite(m) || m < 0.1 || m > 5 || Number(m.toFixed(4)) !== m) invalid("priceMultiplier must be between 0.1 and 5.");
    out.priceMultiplier = m;
  }
  if ("allowCacheBypass" in body) {
    if (typeof body.allowCacheBypass !== "boolean") invalid("allowCacheBypass must be a boolean.");
    out.allowCacheBypass = body.allowCacheBypass;
  }
  if ("sandboxMode" in body) {
    if (typeof body.sandboxMode !== "boolean") invalid("sandboxMode must be a boolean.");
    out.sandboxMode = body.sandboxMode;
  }
  if ("upstreamChannel" in body && body.upstreamChannel !== undefined) {
    if (!["auto", "app", "personal", "round_robin"].includes(String(body.upstreamChannel))) invalid("Invalid upstreamChannel.");
    out.upstreamChannel = normalizeChannelPolicy(body.upstreamChannel);
  }
  if ("customRateLimits" in body) out.customRateLimits = parseRateLimits(body.customRateLimits);
  if ("status" in body && body.status !== undefined) {
    if (!["active", "paused", "suspended", "revoked"].includes(String(body.status))) invalid("Invalid status.");
    out.status = body.status as KeyStatusValue;
  }
  if ("statusReason" in body) {
    if (body.statusReason !== null && typeof body.statusReason !== "string") invalid("statusReason must be a string or null.");
    out.statusReason = body.statusReason === null ? null : body.statusReason.trim().slice(0, 240) || null;
  }
  if ("startsAt" in body) out.startsAt = nullableIsoDate(body.startsAt, "startsAt");
  if ("slidingDurationDays" in body) out.slidingDurationDays = nullableInt(body.slidingDurationDays, 1, 3650, "slidingDurationDays");
  return out;
}

const reservedV4 = ["0.0.0.0/8","10.0.0.0/8","100.64.0.0/10","127.0.0.0/8","169.254.0.0/16","172.16.0.0/12","192.0.0.0/24","192.0.2.0/24","192.31.196.0/24","192.52.193.0/24","192.88.99.0/24","192.168.0.0/16","192.175.48.0/24","198.18.0.0/15","198.51.100.0/24","203.0.113.0/24","224.0.0.0/4","240.0.0.0/4"];
const reservedV6 = ["2001::/23","2001:db8::/32","2002::/16","2620:4f:8000::/48","3fff::/20"];
export function publicAddress(ip: string) {
  if (isIP(ip) === 4) return !ipAllowed(ip, reservedV4);
  return ipAllowed(ip, ["2000::/3"]) && !ipAllowed(ip, reservedV6);
}
