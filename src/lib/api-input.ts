import { ADDRESS_COUNTRIES, generateSyntheticAddresses } from "./address-gen.ts";
import { analyzePan } from "./pan.ts";
import { analyzeGstin, analyzeUpi, analyzeVehicleRc, detectIndianPhoneInfo } from "./india-tools.ts";
import { normalizeEnrichTarget, executeEnrichLookup, type EnrichKind } from "./enrich-service.ts";
import { classifyRequiredOffers, type OfferId } from "./offers.ts";
import { clampLimit, estimateRetailQueryCostUsd, normalizeLang, parseBatchInput } from "./query.ts";
import { ApiError, invalid, object } from "./api-http.ts";
import { isIP } from "node:net";
import { publicAddress } from "./api-policy.ts";
import type { QueryMode } from "./types.ts";

function strings(value: unknown, name: string, max: number) {
  const items = Array.isArray(value) ? value : [value];
  if (!items.length || items.length > max) invalid("Provide between 1 and " + max + " " + name + " values.");
  return items.map(v => {
    if (typeof v !== "string" || !v.trim() || v.length > 2048) invalid("Each " + name + " must be a nonempty string of up to 2048 characters.");
    return v.trim();
  });
}
function bypass(body: Record<string, unknown>) {
  if (body.bypassCache !== undefined && typeof body.bypassCache !== "boolean") invalid("bypassCache must be a boolean.");
  return body.bypassCache === true;
}

export function searchInput(body: Record<string, unknown>) {
  if (body.query == null || body.query === "") throw new ApiError(400, "EMPTY_QUERY", "Provide a query string or string array.");
  const items = parseBatchInput(strings(body.query, "query", 25), 25);
  if (body.limit !== undefined && typeof body.limit !== "number") invalid("limit must be a number.");
  if (body.lang !== undefined && typeof body.lang !== "string") invalid("lang must be a language code.");
  const mode = body.mode === undefined ? "smart" : body.mode;
  if (mode !== "exact" && mode !== "raw" && mode !== "smart") invalid("Use smart, exact or raw mode.");
  return { query: items, mode: mode as QueryMode, limit: clampLimit(body.limit), lang: normalizeLang(body.lang), bypassCache: bypass(body) };
}
export function quoteSearch(input: ReturnType<typeof searchInput>) {
  const breakdown = input.query.map(query => ({ query, retailCostUsd: estimateRetailQueryCostUsd(query, input.limit, input.mode) }));
  return { required: classifyRequiredOffers(input.query), breakdown, retail: Math.round(breakdown.reduce((n,q) => n + q.retailCostUsd, 0) * 1e6) / 1e6 };
}

export const toolScopes = { pan: "pan_decoder", gstin: "pan_decoder", upi: "bank_post", rc: "vehicle", phone: "phone", address: "address_gen" } as const satisfies Record<string, OfferId>;
const analyzers = { pan: analyzePan, gstin: analyzeGstin, upi: analyzeUpi, rc: analyzeVehicleRc,
  phone: (input: string) => {
    const result = detectIndianPhoneInfo(input);
    return result ? { ok: true, ...result } : { ok: false, input, error: "Invalid Indian mobile number." };
  } };
export function toolInput(body: Record<string, unknown>) {
  if (typeof body.action !== "string" || !Object.hasOwn(toolScopes, body.action)) invalid("Choose pan, gstin, upi, rc, phone or address.");
  const action = body.action as keyof typeof toolScopes;
  if (action !== "address") return { action, inputs: strings(body[action], action, 50) } as const;
  const countryCode = body.country === undefined ? "IN" : typeof body.country === "string" && body.country.trim().toUpperCase();
  const country = ADDRESS_COUNTRIES.find(c => c.code === countryCode);
  if (!country) invalid("Choose a supported country code.");
  const text = (value: unknown) => typeof value === "string" ? value.trim().toLowerCase() : "";
  let state = country.states.find(s => s.state.toLowerCase() === text(body.state));
  if (body.state !== undefined && !state) invalid("Unknown state for this country.");
  if (!state && body.city !== undefined) state = country.states.find(s => s.cities.some(c => c.city.toLowerCase() === text(body.city)));
  const city = state?.cities.find(c => c.city.toLowerCase() === text(body.city));
  if (body.city !== undefined && !city) invalid("Unknown city for this location.");
  const count = body.count === undefined ? 3 : body.count;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 20) invalid("count must be an integer from 1 to 20.");
  return { action, countryCode: country.code, stateName: state?.state, cityName: city?.city, count } as const;
}
export function runTool(input: ReturnType<typeof toolInput>) {
  if (input.action === "address") {
    const results = generateSyntheticAddresses(input);
    return { body: { ok: true, action: input.action, count: results.length, results }, retailUsd: 0.002, resultCount: results.length };
  }
  const results = input.inputs.map(value => analyzers[input.action](value));
  return { body: { ok: true, action: input.action, results }, retailUsd: 0.002, resultCount: results.filter(r => r.ok).length };
}

export const enrichScopes: Record<EnrichKind, OfferId> = { domain: "domain_dns", ssl: "domain_dns", ip: "ip_leak", ifsc: "bank_post", pincode: "bank_post" };
export function enrichInput(body: Record<string, unknown>) {
  const batch = "items" in body;
  if (batch && ("type" in body || "value" in body)) invalid("Choose a single lookup or an items array.");
  const items = batch ? body.items : [body];
  if (!Array.isArray(items) || !items.length || items.length > 10) invalid("Provide 1 to 10 enrichment items.");
  const normalized = items.map(item => {
    const { type, value } = object(item);
    if (typeof type !== "string" || !Object.hasOwn(enrichScopes, type) || typeof value !== "string" || value.length > 2048) invalid("Provide a supported type and target string for each item.");
    const kind = type as EnrichKind;
    const norm = normalizeEnrichTarget(kind, value);
    if (!norm.ok || (kind === "ip" && !publicAddress(norm.normalized))) throw new ApiError(400, "INVALID_TARGET", norm.ok ? "Invalid IP address." : norm.error);
    const target = kind === "ip" && isIP(norm.normalized) === 6 ? new URL("http://[" + norm.normalized + "]").hostname.slice(1,-1) : norm.normalized;
    return { type: kind, value: target };
  });
  const unique = [...new Map(normalized.map(item => [item.type + ":" + item.value, item])).values()];
  return { batch, items: unique, bypassCache: bypass(body) };
}
export async function runEnrich(input: ReturnType<typeof enrichInput>, lookup = executeEnrichLookup) {
  const results = await Promise.all(input.items.map(async item => {
    try {
      const out = await lookup(item.type, item.value, input.bypassCache);
      if (out.ok) return { ...item, ...out };
      if (!input.batch) throw new ApiError(out.status, "LOOKUP_FAILED", "Lookup Engine could not resolve this target.");
    } catch (err) {
      if (!input.batch) throw err instanceof ApiError ? err : new ApiError(502, "LOOKUP_FAILED", "Lookup Engine could not complete this lookup.");
    }
    return { ...item, ok: false, cached: false, result: null, error: "Lookup Engine could not resolve this target.", code: "LOOKUP_FAILED" };
  }));
  const first = results[0];
  const successes = results.filter(item => item.ok).length;
  return { body: input.batch ? { ok: true, results, count: results.length } : { ok: true, kind: first.type, value: first.value, result: first.result, cached: first.cached },
    retailUsd: successes * 0.005, cacheHits: results.filter(r => r.cached).length, resultCount: successes, cacheItems: results.length };
}
