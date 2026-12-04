import { isIP } from "node:net";
import { invalid } from "./api-http.ts";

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

export interface KeyPolicy { allowedIps?: string[]; allowedOrigins?: string[]; monthlySpendLimitUsd?: number | null }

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

const reservedV4 = ["0.0.0.0/8","10.0.0.0/8","100.64.0.0/10","127.0.0.0/8","169.254.0.0/16","172.16.0.0/12","192.0.0.0/24","192.0.2.0/24","192.31.196.0/24","192.52.193.0/24","192.88.99.0/24","192.168.0.0/16","192.175.48.0/24","198.18.0.0/15","198.51.100.0/24","203.0.113.0/24","224.0.0.0/4","240.0.0.0/4"];
const reservedV6 = ["2001::/23","2001:db8::/32","2002::/16","2620:4f:8000::/48","3fff::/20"];
export function publicAddress(ip: string) {
  if (isIP(ip) === 4) return !ipAllowed(ip, reservedV4);
  return ipAllowed(ip, ["2000::/3"]) && !ipAllowed(ip, reservedV6);
}
