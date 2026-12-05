import { after, NextRequest, NextResponse } from "next/server";
import {
  consumeDailyFreeQuota,
  refundDailyFreeQuota,
  refundKeyCredits,
  reserveKeyCredits,
  resolveSessionFromRequest,
  type SessionContext,
} from "@/lib/access-control";
import { checkRateLimit, SESSION_COOKIE_NAME } from "@/lib/auth";
import { executeOsintSearch, LeakOsintError } from "@/lib/leakosint";
import { classifyRequiredOffers } from "@/lib/offers";
import { clampLimit, estimateRetailQueryCostUsd, parseBatchInput } from "@/lib/query";
import { recordUserActivity } from "@/lib/user-activity";
import type { SearchRequestBody } from "@/lib/types";

export async function executeAccountSearch(req: NextRequest, resolved?: SessionContext) {
  const ctx = resolved ?? await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    const res = NextResponse.json(
      {
        ok: false,
        code: ctx.kicked ? "SESSION_REPLACED" : "UNAUTHORIZED",
        kicked: Boolean(ctx.kicked),
        error: ctx.kicked ? "Session ended because another login replaced your slot." : "Unauthorized",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
    if (ctx.kicked) res.cookies.delete(SESSION_COOKIE_NAME);
    return res;
  }

  const rl = await checkRateLimit(req, { bucket: "search", maxRequests: 30, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, code: "CLIENT_RATE_LIMIT", error: `Too many requests. Try again in ${rl.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec), "Cache-Control": "no-store" } }
    );
  }

  let body: SearchRequestBody;
  try {
    body = (await req.json()) as SearchRequestBody;
  } catch {
    return NextResponse.json(
      { ok: false, code: "BAD_JSON", error: "Invalid JSON body." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawQuery = body.query ?? "";
  let effectiveLimit = clampLimit(body.limit);
  let usedFreeUnits = 0;
  let reservedUsd = 0;
  let dailyFreeRemaining: number | null = ctx.dailyFreeRemaining;
  let dailyFreeLimit: number | null = ctx.dailyFreeEffectiveLimit;
  let remainingCreditsUsd: number | null | undefined = ctx.creditsUsd;

  if (ctx.role === "key" && ctx.keyId) {
    const allowedSet = new Set(ctx.allowedOffers);
    const needed = classifyRequiredOffers(rawQuery);
    const denied = needed.find((offer) => !allowedSet.has(offer));
    if (denied) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_OFFER",
          error: `Your plan does not include "${denied}". Upgrade in Pricing to unlock it.`,
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const maxAllowedBatch = ctx.maxBatchSize ?? 25;
    const items = parseBatchInput(rawQuery, 25);
    if (items.length > maxAllowedBatch) {
      return NextResponse.json(
        {
          ok: false,
          code: "BATCH_CAP",
          error: `Your current plan allows up to ${maxAllowedBatch} targets per batch. Upgrade for 25-target batches.`,
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const maxAllowedLimit = ctx.maxQueryLimit ?? 10000;
    effectiveLimit = Math.min(effectiveLimit, maxAllowedLimit);
    const units = Math.max(1, items.length);
    const searchMode = body.mode || "smart";

    const quotaAttempt = await consumeDailyFreeQuota(ctx.keyId, units);
    dailyFreeRemaining = quotaAttempt.dailyFreeRemaining;
    dailyFreeLimit = quotaAttempt.dailyFreeEffectiveLimit;

    if (quotaAttempt.consumed) {
      usedFreeUnits = units;
    } else if (body.cliFreeOnly === true) {
      return NextResponse.json({ok:false,code:"FREE_QUOTA_EXHAUSTED",error:"Daily free allowance finished. It resets at midnight UTC.",dailyFreeRemaining,dailyFreeLimit},{status:402,headers:{"Cache-Control":"no-store"}});
    } else {
      const retailTotal =
        Math.round(
          items.reduce((sum, q) => sum + estimateRetailQueryCostUsd(q, effectiveLimit, searchMode), 0) * 1_000_000
        ) / 1_000_000;

      const reservation = await reserveKeyCredits(ctx.keyId, retailTotal, undefined, ctx.sessionKind === "cli");
      remainingCreditsUsd = reservation.remainingCreditsUsd;
      if (!reservation.reserved) {
        if (reservation.approvalRequired) return NextResponse.json({ok:false,code:"CLI_WALLET_APPROVAL_REQUIRED",error:"Daily free allowance finished. Approve automatic wallet use to continue.",dailyFreeRemaining,dailyFreeLimit},{status:403,headers:{"Cache-Control":"no-store"}});
        return NextResponse.json(
          {
            ok: false,
            code: "INSUFFICIENT_CREDITS",
            dailyFreeRemaining,
            dailyFreeLimit,
            error: ctx.sessionKind === "cli" ? "Daily free allowance finished and the USD wallet has insufficient balance. Top up or upgrade to continue." : `Daily quota finished (${dailyFreeRemaining}/${dailyFreeLimit} left today) and balance is $${(ctx.creditsUsd ?? 0).toFixed(4)} (needs $${retailTotal.toFixed(4)}). Top up or upgrade your plan.`,
          },
          { status: 402, headers: { "Cache-Control": "no-store" } }
        );
      }
      reservedUsd = reservation.remainingCreditsUsd === null ? 0 : retailTotal;
    }
  }

  try {
    const effectiveKeyMode = ctx.role === "key" ? "personal" : body.keyMode;
    const result = await executeOsintSearch({
      query: rawQuery,
      limit: effectiveLimit,
      lang: body.lang,
      mode: body.mode,
      keyMode: effectiveKeyMode,
      bypassCache: body.bypassCache,
      onAfter: (fn) => after(fn),
      noStoreCache: ctx.sessionKind === "cli",
    });

    // Expose retail billing (not raw upstream rate) to scoped client accounts
    const clientResults =
      ctx.role === "key"
        ? result.results.map((r) => {
            const retailPerItem = usedFreeUnits > 0 || reservedUsd === 0 ? 0 : estimateRetailQueryCostUsd(r.query, effectiveLimit, body.mode || "smart");
            return {
              ...r,
              upstreamPriceUsd: retailPerItem,
              billedCostUsd: retailPerItem,
            };
          })
        : result.results;

    const clientTotalCost =
      ctx.role === "key"
        ? reservedUsd
        : result.totalCostUsd;

    const totalDatabases = clientResults.reduce((acc, r) => acc + r.totalDatabases, 0);
    const totalResults = clientResults.reduce((acc, r) => acc + r.totalResults, 0);
    const cleanItems = parseBatchInput(rawQuery, 25);
    const queryDisplay =
      cleanItems.length > 1
        ? `${cleanItems[0]} (+${cleanItems.length - 1})`
        : cleanItems[0] || String(rawQuery);
    const responsePayload = {
      ...result,
      results: clientResults,
      totalCostUsd: clientTotalCost,
      ...(ctx.role === "key"
        ? {
            remainingCreditsUsd,
            ...(ctx.sessionKind === "cli" ? { cliHistoryAccount: ctx.keyId } : {}),
            dailyFreeRemaining,
            dailyFreeLimit,
            maxQueryLimit: ctx.maxQueryLimit ?? 10000,
            maxBatchSize: ctx.maxBatchSize ?? 25,
          }
        : {}),
    };

    if (ctx.sessionKind !== "cli") after(() =>
      recordUserActivity({
        req,
        ownerKeyId: ctx.keyId || (ctx.role === "root" ? "root" : "global"),
        clientId: ctx.clientId || (ctx.role === "root" ? "ROOT" : "GLOBAL"),
        entryType: "search",
        source: "web",
        action: cleanItems.length > 1 ? "batch" : "search",
        queryDisplay,
        rawQuery: cleanItems.length > 1 ? cleanItems : cleanItems[0] || String(rawQuery),
        mode: body.mode || "smart",
        limit: effectiveLimit,
        isBatch: cleanItems.length > 1,
        totalDatabases,
        totalResults,
        cacheHits: result.cacheHits,
        usedFreeQuota: usedFreeUnits,
        billedCostUsd: clientTotalCost,
        upstreamCostUsd: result.totalCostUsd,
        responseSnapshot: responsePayload,
      })
    );

    return NextResponse.json(
      responsePayload,
      {
        headers: {
          "X-RateLimit-Remaining": String(rl.remaining),
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (err) {
    if (usedFreeUnits > 0 && ctx.keyId) {
      const refunded = await refundDailyFreeQuota(ctx.keyId, usedFreeUnits);
      if (refunded !== null) dailyFreeRemaining = refunded;
    }
    if (reservedUsd > 0 && ctx.keyId) {
      const refundedCred = await refundKeyCredits(ctx.keyId, reservedUsd);
      if (refundedCred !== null) remainingCreditsUsd = refundedCred;
    }
    if (err instanceof LeakOsintError) {
      return NextResponse.json(
        {
          ok: false,
          code: err.code,
          error: err.message,
          ...(ctx.role === "key" ? { dailyFreeRemaining, dailyFreeLimit, remainingCreditsUsd } : {}),
        },
        { status: err.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { ok: false, code: "INTERNAL_ERROR", error: "Unexpected backend error." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
