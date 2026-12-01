import { after, NextRequest, NextResponse } from "next/server";
import { refundKeyCredits, reserveKeyCredits } from "@/lib/access-control";
import { recordApiKeyUsage } from "@/lib/api-keys";
import { executeEnrichLookup, normalizeEnrichTarget, type EnrichKind } from "@/lib/enrich-service";
import { recordUserActivity } from "@/lib/user-activity";
import { guardV1ApiRequest } from "@/lib/v1-guard";

export const runtime = "nodejs";
export const maxDuration = 25;

const METERED_ENRICH_COST_USD = 0.005;

export async function POST(req: NextRequest) {
  const guard = await guardV1ApiRequest(req, true);
  if (!guard.ok) return guard.response;

  const { apiKey, ownerDoc, rateLimit } = guard;

  let body: { type?: string; value?: string; bypassCache?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: "BAD_JSON", error: "Invalid JSON body." },
      { status: 400, headers: rateLimit.headers }
    );
  }

  const kind = body.type as EnrichKind;
  const rawVal = typeof body.value === "string" ? body.value.trim() : "";
  if (!rawVal || !["ip", "domain", "ifsc", "pincode"].includes(kind)) {
    return NextResponse.json(
      { ok: false, code: "BAD_REQUEST", error: "Provide valid type (ip|domain|ifsc|pincode) and value." },
      { status: 400, headers: rateLimit.headers }
    );
  }

  const requiredScope =
    kind === "ip" ? "ip_leak" : kind === "domain" ? "domain_dns" : "bank_post";
  if (!apiKey.allowedOffers.includes(requiredScope)) {
    return NextResponse.json(
      { ok: false, code: "FORBIDDEN_API_SCOPE", error: `API key missing "${requiredScope}" scope.` },
      { status: 403, headers: rateLimit.headers }
    );
  }

  const norm = normalizeEnrichTarget(kind, rawVal);
  if (!norm.ok) {
    return NextResponse.json(
      { ok: false, code: "INVALID_TARGET", error: norm.error },
      { status: 400, headers: rateLimit.headers }
    );
  }

  let billedUsd = 0;
  let remainingCreditsUsd: number | null = ownerDoc ? ownerDoc.creditsUsd : null;

  if (apiKey.keyType === "metered" && ownerDoc && ownerDoc.creditsUsd !== null) {
    billedUsd = METERED_ENRICH_COST_USD;
    const res = await reserveKeyCredits(ownerDoc._id, billedUsd);
    remainingCreditsUsd = res.remainingCreditsUsd;
    if (!res.reserved) {
      return NextResponse.json(
        {
          ok: false,
          code: "INSUFFICIENT_CREDITS",
          error: `Insufficient balance ($${(remainingCreditsUsd ?? 0).toFixed(4)}).`,
        },
        { status: 402, headers: rateLimit.headers }
      );
    }
  }

  const outcome = await executeEnrichLookup(kind, norm.normalized, Boolean(body.bypassCache));
  if (!outcome.ok) {
    if (billedUsd > 0 && ownerDoc) {
      await refundKeyCredits(ownerDoc._id, billedUsd);
    }
    return NextResponse.json(
      { ok: false, error: outcome.error },
      { status: outcome.status, headers: rateLimit.headers }
    );
  }

  after(async () => {
    await Promise.all([
      recordApiKeyUsage(apiKey._id, billedUsd),
      recordUserActivity({
        req,
        ownerKeyId: apiKey.ownerKeyId,
        clientId: apiKey.clientId,
        entryType: "enrich",
        source: "api",
        apiKeyId: apiKey._id,
        action: kind,
        queryDisplay: `${kind.toUpperCase()}: ${norm.normalized}`,
        rawQuery: norm.normalized,
        totalDatabases: 1,
        totalResults: 1,
        cacheHits: outcome.cached ? 1 : 0,
        billedCostUsd: billedUsd,
        upstreamCostUsd: 0,
        responseSnapshot: outcome.result as Record<string, unknown>,
      }),
    ]);
  });

  return NextResponse.json(
    {
      ok: true,
      kind,
      value: norm.normalized,
      cached: outcome.cached,
      result: outcome.result,
      billing: { keyType: apiKey.keyType, chargedUsd: billedUsd, remainingBalanceUsd: remainingCreditsUsd },
    },
    { headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
  );
}
