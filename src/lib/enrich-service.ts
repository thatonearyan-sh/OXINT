import { getJsonCache, setJsonCache } from "./cache.ts";
import { inspectSsl } from "./ssl-check.ts";
import {
  classifyIfscBank,
  cleanDomain,
  getDistrictStdCode,
  getPincodeZone,
  getSwiftCode,
  isPublicIpAddress,
  isValidDomain,
  validateIfsc,
  validatePincode,
} from "./india-tools.ts";

export type EnrichKind = "ip" | "domain" | "ifsc" | "pincode" | "ssl";

const CACHE_TTL_24H = 24 * 60 * 60;
const COMPOUND_SLD_RE = /\.(?:co|org|net|gov|ac|edu)\.[a-z]{2}$/i;

function getApexDomainCandidate(domain: string): string | null {
  const parts = domain.split(".");
  if (parts.length <= 2) return null;
  const keep = COMPOUND_SLD_RE.test(domain) && parts.length > 3 ? 3 : 2;
  if (parts.length <= keep) return null;
  return parts.slice(-keep).join(".");
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<{ status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "oxint-enrich/1.0" },
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeEnrichTarget(
  kind: EnrichKind,
  rawVal: string
): { ok: true; normalized: string } | { ok: false; error: string } {
  let normalized = rawVal.trim();
  if (kind === "ip") {
    if (!isPublicIpAddress(normalized)) {
      return { ok: false, error: "Provide a valid public IPv4 or IPv6 address." };
    }
    return { ok: true, normalized };
  }
  if (kind === "ssl") {
    normalized = normalized.toLowerCase();
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(normalized) || normalized.length > 253) return { ok: false, error: "Provide a public domain without a URL, port or path." };
    return { ok: true, normalized };
  }
  if (kind === "domain") {
    normalized = cleanDomain(normalized);
    if (!isValidDomain(normalized)) {
      return { ok: false, error: "Provide a valid public domain (e.g., example.com)." };
    }
    return { ok: true, normalized };
  }
  if (kind === "ifsc") {
    normalized = normalized.toUpperCase();
    if (!validateIfsc(normalized)) {
      return { ok: false, error: "Invalid IFSC format (Expected: 4 letters + 0 + 6 alphanumeric)." };
    }
    return { ok: true, normalized };
  }
  if (!validatePincode(normalized)) {
    return { ok: false, error: "Invalid Indian pincode (6 digits, cannot start with 0)." };
  }
  return { ok: true, normalized };
}

export async function executeEnrichLookup(
  kind: EnrichKind,
  normalized: string,
  bypassCache = false,
  noStoreCache = false
): Promise<{ ok: true; cached: boolean; result: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const cacheKey = `enrich:${kind}:${normalized}`;
  if (!bypassCache && !noStoreCache) {
    const cached = await getJsonCache<Record<string, unknown>>(cacheKey);
    if (cached) {
      return { ok: true, cached: true, result: cached };
    }
  }

  let result: Record<string, unknown> | null = null;

  if (kind === "ssl") {
    try { result = await inspectSsl(normalized); } catch { return { ok: false, status: 502, error: "Could not inspect this public domain certificate." }; }
  } else if (kind === "ip") {
    const { status, data } = await fetchJsonWithTimeout(`https://ipwho.is/${encodeURIComponent(normalized)}`);
    const d = data as Record<string, unknown> | null;
    if (status !== 200 || !d || d.success === false) {
      return { ok: false, status: 404, error: (d?.message as string) || "IP lookup failed." };
    }
    const conn = (d.connection as Record<string, unknown>) || {};
    const tz = (d.timezone as Record<string, unknown>) || {};
    result = {
      ip: d.ip,
      city: d.city || "—",
      region: d.region || "—",
      country: d.country || "—",
      countryCode: d.country_code || "",
      postal: d.postal || "—",
      lat: d.latitude,
      lon: d.longitude,
      isp: conn.isp || "—",
      networkType: conn.type || "Not provided",
      org: conn.org || "—",
      asn: conn.asn ? `AS${conn.asn}` : "—",
      domain: conn.domain || "—",
      timezone: tz.id ? `${tz.id} (${tz.utc || ""})` : "—",
    };
  } else if (kind === "ifsc") {
    const { status, data } = await fetchJsonWithTimeout(`https://ifsc.razorpay.com/${encodeURIComponent(normalized)}`);
    const d = data as Record<string, unknown> | null;
    if (status === 404 || !d || !d.IFSC) {
      return { ok: false, status: 404, error: `IFSC ${normalized} not found in RBI registry.` };
    }
    const bank = String(d.BANK || "");
    result = {
      ifsc: d.IFSC,
      bank,
      bankType: classifyIfscBank(bank),
      swiftPrefix: getSwiftCode(bank),
      branch: d.BRANCH || "—",
      address: d.ADDRESS || "—",
      city: d.CITY || "—",
      district: d.DISTRICT || "—",
      state: d.STATE || "—",
      contact: d.CONTACT || "—",
      micr: d.MICR || "—",
      neft: Boolean(d.NEFT),
      rtgs: Boolean(d.RTGS),
      imps: Boolean(d.IMPS),
      upi: Boolean(d.UPI),
    };
  } else if (kind === "pincode") {
    const { status, data } = await fetchJsonWithTimeout(
      `https://api.postalpincode.in/pincode/${encodeURIComponent(normalized)}`,
      15_000
    );
    const arr = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    const first = arr[0];
    if (status !== 200 || !first || first.Status !== "Success" || !Array.isArray(first.PostOffice)) {
      return { ok: false, status: 404, error: `Pincode ${normalized} not found.` };
    }
    const offices = (first.PostOffice as Record<string, unknown>[]).slice(0, 15).map((po) => ({
      name: String(po.Name || ""),
      branchType: String(po.BranchType || ""),
      deliveryStatus: String(po.DeliveryStatus || ""),
      district: String(po.District || ""),
      division: String(po.Division || ""),
      region: String(po.Region || ""),
      circle: String(po.Circle || ""),
      state: String(po.State || ""),
    }));
    const district = offices[0]?.district || "";
    result = {
      pincode: normalized,
      zone: getPincodeZone(normalized),
      stdCode: getDistrictStdCode(district) || "—",
      district,
      state: offices[0]?.state || "—",
      circle: offices[0]?.circle || "—",
      offices,
    };
  } else if (kind === "domain") {
    const [aRes, mxRes, nsRes, txtRes, rdapRes] = await Promise.allSettled([
      fetchJsonWithTimeout(`https://dns.google/resolve?name=${encodeURIComponent(normalized)}&type=A`, 6000),
      fetchJsonWithTimeout(`https://dns.google/resolve?name=${encodeURIComponent(normalized)}&type=MX`, 6000),
      fetchJsonWithTimeout(`https://dns.google/resolve?name=${encodeURIComponent(normalized)}&type=NS`, 6000),
      fetchJsonWithTimeout(`https://dns.google/resolve?name=${encodeURIComponent(normalized)}&type=TXT`, 6000),
      fetchJsonWithTimeout(`https://rdap.org/domain/${encodeURIComponent(normalized)}`, 6000),
    ]);

    const extractDns = (res: PromiseSettledResult<{ status: number; data: unknown }>): string[] => {
      if (res.status !== "fulfilled" || !res.value.data) return [];
      const ans = (res.value.data as { Answer?: { data?: string }[] }).Answer;
      return Array.isArray(ans) ? ans.map((x) => String(x.data || "").replace(/^"|"$/g, "")).filter(Boolean).slice(0, 6) : [];
    };

    let registrar = "—";
    let created = "—";
    let expires = "—";
    let rdapPayload =
      rdapRes.status === "fulfilled" && rdapRes.value.status === 200 ? rdapRes.value.data : null;

    if (!rdapPayload) {
      const apex = getApexDomainCandidate(normalized);
      if (apex) {
        const fallbackRdap = await fetchJsonWithTimeout(`https://rdap.org/domain/${encodeURIComponent(apex)}`, 6000).catch(() => null);
        if (fallbackRdap && fallbackRdap.status === 200 && fallbackRdap.data) {
          rdapPayload = fallbackRdap.data;
        }
      }
    }

    if (rdapPayload) {
      const rdap = rdapPayload as {
        events?: { eventAction?: string; eventDate?: string }[];
        entities?: { roles?: string[]; vcardArray?: unknown[] }[];
      };
      for (const ev of rdap.events || []) {
        if (ev.eventAction === "registration" && ev.eventDate) created = ev.eventDate.slice(0, 10);
        if (ev.eventAction === "expiration" && ev.eventDate) expires = ev.eventDate.slice(0, 10);
      }
      const regEnt = (rdap.entities || []).find((e) => e.roles?.includes("registrar"));
      if (regEnt && Array.isArray(regEnt.vcardArray) && Array.isArray(regEnt.vcardArray[1])) {
        const fn = (regEnt.vcardArray[1] as unknown[][]).find((row) => row[0] === "fn");
        if (fn && typeof fn[3] === "string") registrar = fn[3];
      }
    }

    result = {
      domain: normalized,
      registrar,
      created,
      expires,
      dns: {
        A: extractDns(aRes),
        MX: extractDns(mxRes),
        NS: extractDns(nsRes),
        TXT: extractDns(txtRes),
      },
    };
  }

  if (result && !noStoreCache) {
    await setJsonCache(cacheKey, result, kind === "ssl" ? 15 * 60 : CACHE_TTL_24H);
  }

  return { ok: true, cached: false, result: result || {} };
}
