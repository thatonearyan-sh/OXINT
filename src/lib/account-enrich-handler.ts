import { after, NextRequest, NextResponse } from "next/server";
import { consumeDailyFreeQuota, refundDailyFreeQuota, resolveSessionFromRequest, type SessionContext } from "@/lib/access-control";
import { checkRateLimit, SESSION_COOKIE_NAME } from "@/lib/auth";
import { executeEnrichLookup, normalizeEnrichTarget, type EnrichKind } from "@/lib/enrich-service";
import { recordUserActivity } from "@/lib/user-activity";

export async function executeAccountEnrichment(req: NextRequest, resolved?: SessionContext) {
  try {
    const ctx = resolved ?? await resolveSessionFromRequest(req);
    if (!ctx.authenticated) {
      const res = NextResponse.json(
        {
          ok: false,
          kicked: Boolean(ctx.kicked),
          error: ctx.kicked ? "Session ended because another login replaced your slot." : "Authentication required.",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
      if (ctx.kicked) res.cookies.delete(SESSION_COOKIE_NAME);
      return res;
    }

    const rate = await checkRateLimit(req, { bucket: "enrich", maxRequests: 40, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: `Rate limit exceeded. Retry in ${rate.retryAfterSec}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec), "Cache-Control": "no-store" } }
      );
    }

    const body = (await req.json()) as { type?: string; value?: string; bypassCache?: boolean };
    const kind = body.type as EnrichKind;
    const rawVal = typeof body.value === "string" ? body.value.trim() : "";
    if (!rawVal || !["ip", "domain", "ssl", "ifsc", "pincode"].includes(kind)) {
      return NextResponse.json(
        { ok: false, error: "Provide valid type (ip|domain|ssl|ifsc|pincode) and value." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (ctx.role === "key") {
      const requiredScope =
        kind === "ip" ? "ip_leak" : (kind === "domain" || kind === "ssl") ? "domain_dns" : "bank_post";
      if (!ctx.allowedOffers.includes(requiredScope)) {
        return NextResponse.json(
          { ok: false, error: `Your access plan does not include ${kind.toUpperCase()} enrichment.` },
          { status: 403, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    const norm = normalizeEnrichTarget(kind, rawVal);
    if (!norm.ok) {
      return NextResponse.json(
        { ok: false, error: norm.error },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    let dailyFreeRemaining: number | null = ctx.dailyFreeRemaining;
    let dailyFreeLimit: number | null = ctx.dailyFreeEffectiveLimit;
    let usedFree = 0;
    if (ctx.role === "key" && ctx.keyId && ctx.creditsUsd !== null && ctx.creditsUsd <= 0) {
      const quota = await consumeDailyFreeQuota(ctx.keyId, 1);
      dailyFreeRemaining = quota.dailyFreeRemaining;
      dailyFreeLimit = quota.dailyFreeEffectiveLimit;
      if (!quota.consumed) {
        return NextResponse.json(
          {
            ok: false,
            code: "INSUFFICIENT_CREDITS",
            dailyFreeRemaining,
            dailyFreeLimit,
            error: `Daily free quota finished (${dailyFreeRemaining}/${dailyFreeLimit} left today). Upgrade or add credits to continue.`,
          },
          { status: 402, headers: { "Cache-Control": "no-store" } }
        );
      }
      usedFree = 1;
    }

    let outcome: Awaited<ReturnType<typeof executeEnrichLookup>>;
    try {
      outcome = await executeEnrichLookup(kind, norm.normalized, Boolean(body.bypassCache), ctx.sessionKind === "cli");
    } catch (error) {
      if (usedFree && ctx.keyId && ctx.sessionKind === "cli") await refundDailyFreeQuota(ctx.keyId, usedFree);
      throw error;
    }
    if (!outcome.ok) {
      if (usedFree && ctx.keyId && ctx.sessionKind === "cli") await refundDailyFreeQuota(ctx.keyId, usedFree);
      return NextResponse.json(
        { ok: false, error: outcome.error },
        { status: outcome.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (ctx.sessionKind !== "cli") after(() =>
      recordUserActivity({
        req,
        ownerKeyId: ctx.keyId || (ctx.role === "root" ? "root" : "global"),
        clientId: ctx.clientId || (ctx.role === "root" ? "ROOT" : "GLOBAL"),
        entryType: "enrich",
        source: "web",
        action: kind,
        queryDisplay: `${kind.toUpperCase()}: ${norm.normalized}`,
        rawQuery: norm.normalized,
        totalDatabases: 1,
        totalResults: 1,
        cacheHits: outcome.cached ? 1 : 0,
        usedFreeQuota: usedFree,
        billedCostUsd: 0,
        upstreamCostUsd: 0,
        responseSnapshot: outcome.result as Record<string, unknown>,
      })
    );

    return NextResponse.json(
      {
        ok: true,
        kind,
        value: norm.normalized,
        cached: outcome.cached,
        result: outcome.result,
        ...(ctx.role === "key" ? { dailyFreeRemaining, dailyFreeLimit } : {}),
        ...(ctx.sessionKind === "cli" ? { chargedUsd: 0, remainingCreditsUsd: ctx.creditsUsd, usedFreeQuota: usedFree } : {}),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Enrichment failed." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
