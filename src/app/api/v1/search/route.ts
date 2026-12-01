import { after, NextRequest, NextResponse } from "next/server";
import { refundKeyCredits, reserveKeyCredits } from "@/lib/access-control";
import { recordApiKeyUsage } from "@/lib/api-keys";
import { executeOsintSearch, LeakOsintError } from "@/lib/leakosint";
import { classifyRequiredOffers } from "@/lib/offers";
import { clampLimit, estimateRetailQueryCostUsd, parseBatchInput } from "@/lib/query";
import { recordUserActivity } from "@/lib/user-activity";
import { guardV1ApiRequest } from "@/lib/v1-guard";
import type { SearchRequestBody } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const guard = await guardV1ApiRequest(req, true);
  if (!guard.ok) return guard.response;

  const { apiKey, ownerDoc, rateLimit } = guard;

  let body: SearchRequestBody;
  try {
    body = (await req.json()) as SearchRequestBody;
  } catch {
    return NextResponse.json(
      { ok: false, code: "BAD_JSON", error: "Invalid JSON body." },
      { status: 400, headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
    );
  }

  const rawQuery = body.query ?? "";
  const needed = classifyRequiredOffers(rawQuery);
  const keyOffersSet = new Set(apiKey.allowedOffers);
  const deniedOnKey = needed.find((o) => !keyOffersSet.has(o));
  if (deniedOnKey) {
    return NextResponse.json(
      {
        ok: false,
        code: "FORBIDDEN_API_SCOPE",
        error: `This API key is not scoped for "${deniedOnKey}".`,
      },
      { status: 403, headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
    );
  }

  // Metered keys cannot exceed their owner's unlocked modules
  if (apiKey.keyType === "metered" && ownerDoc) {
    const ownerOffersSet = new Set(ownerDoc.allowedOffers);
    const deniedOnOwner = needed.find((o) => !ownerOffersSet.has(o));
    if (deniedOnOwner) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_ACCOUNT_SCOPE",
          error: `Owner account plan has not unlocked "${deniedOnOwner}".`,
        },
        { status: 403, headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
      );
    }
  }

  const items = parseBatchInput(rawQuery, 25);
  if (items.length === 0) {
    return NextResponse.json(
      { ok: false, code: "EMPTY_QUERY", error: "Provide a query string or string[] (max 25)." },
      { status: 400, headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
    );
  }

  const limit = clampLimit(body.limit);
  const mode = body.mode || "smart";
  let billedUsd = 0;
  let remainingCreditsUsd: number | null = ownerDoc ? ownerDoc.creditsUsd : null;

  if (apiKey.keyType === "metered" && ownerDoc && ownerDoc.creditsUsd !== null) {
    billedUsd =
      Math.round(
        items.reduce((sum, q) => sum + estimateRetailQueryCostUsd(q, limit, mode), 0) * 1_000_000
      ) / 1_000_000;

    const reserved = await reserveKeyCredits(ownerDoc._id, billedUsd);
    remainingCreditsUsd = reserved.remainingCreditsUsd;
    if (!reserved.reserved) {
      return NextResponse.json(
        {
          ok: false,
          code: "INSUFFICIENT_CREDITS",
          balanceUsd: remainingCreditsUsd ?? 0,
          requiredUsd: billedUsd,
          error: `Insufficient owner account balance ($${(remainingCreditsUsd ?? 0).toFixed(4)}; needs $${billedUsd.toFixed(4)}).`,
        },
        { status: 402, headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
      );
    }
  }

  try {
    const result = await executeOsintSearch({
      query: rawQuery,
      limit,
      lang: body.lang,
      mode,
      keyMode: "personal",
      bypassCache: Boolean(body.bypassCache),
      onAfter: (fn) => after(fn),
    });

    const clientResults = result.results.map((r) => ({
      ...r,
      billedCostUsd:
        apiKey.keyType === "unlimited"
          ? 0
          : estimateRetailQueryCostUsd(r.query, limit, mode),
      upstreamPriceUsd: undefined,
    }));
    const v1ResponsePayload = {
      ok: true as const,
      count: result.count,
      results: clientResults,
      totalCostUsd: billedUsd,
      totalTimeSec: result.totalTimeSec,
      cacheHits: result.cacheHits,
      keyMode: "personal" as const,
      billing: {
        keyType: apiKey.keyType,
        chargedUsd: billedUsd,
        remainingBalanceUsd: remainingCreditsUsd,
      },
      rateLimit: {
        remainingSecond: rateLimit.remainingSec,
        remainingMinute: rateLimit.remainingMin,
        remainingHour: rateLimit.remainingHour,
        remainingDay: rateLimit.remainingDay,
      },
    };
    const totalDatabases = result.results.reduce((acc, r) => acc + r.totalDatabases, 0);
    const totalResults = result.results.reduce((acc, r) => acc + r.totalResults, 0);
    const queryDisplay =
      items.length > 1 ? `${items[0]} (+${items.length - 1})` : items[0] || String(rawQuery);

    after(async () => {
      await Promise.all([
        recordApiKeyUsage(apiKey._id, billedUsd),
        recordUserActivity({
          req,
          ownerKeyId: apiKey.ownerKeyId,
          clientId: apiKey.clientId,
          entryType: "search",
          source: "api",
          apiKeyId: apiKey._id,
          action: items.length > 1 ? "batch" : "search",
          queryDisplay,
          rawQuery: items.length > 1 ? items : items[0] || String(rawQuery),
          mode,
          limit,
          isBatch: items.length > 1,
          totalDatabases,
          totalResults,
          cacheHits: result.cacheHits,
          usedFreeQuota: 0,
          billedCostUsd: billedUsd,
          upstreamCostUsd: result.totalCostUsd,
          responseSnapshot: v1ResponsePayload,
        }),
      ]);
    });

    return NextResponse.json(
      v1ResponsePayload,
      { headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (billedUsd > 0 && ownerDoc) {
      const refunded = await refundKeyCredits(ownerDoc._id, billedUsd);
      if (refunded !== null) remainingCreditsUsd = refunded;
    }
    if (err instanceof LeakOsintError) {
      return NextResponse.json(
        { ok: false, code: err.code, error: err.message },
        { status: err.status, headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { ok: false, code: "INTERNAL_ERROR", error: "Search request failed." },
      { status: 500, headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
    );
  }
}
