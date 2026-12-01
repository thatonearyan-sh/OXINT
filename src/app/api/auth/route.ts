import { NextRequest, NextResponse } from "next/server";
import {
  authenticateWithPasscode,
  resolveSessionFromRequest,
  revokeSessionByToken,
} from "@/lib/access-control";
import { checkRateLimit, getClientIp, isPasscodeRequired, SESSION_COOKIE_NAME } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  return NextResponse.json(
    {
      ok: true,
      authRequired: isPasscodeRequired(),
      authenticated: ctx.authenticated,
      kicked: Boolean(ctx.kicked),
      role: ctx.role,
      clientId: ctx.clientId,
      fullName: ctx.fullName,
      email: ctx.email,
      planTier: ctx.planTier,
      passType: ctx.passType,
      passActive: Boolean(ctx.passActive),
      passExpiresAt: ctx.passExpiresAt ?? null,
      maxQueryLimit: ctx.maxQueryLimit ?? 10000,
      maxBatchSize: ctx.maxBatchSize ?? 25,
      freeApiKeySlots: ctx.freeApiKeySlots ?? 0,
      allowedOffers: ctx.allowedOffers,
      creditsUsd: ctx.creditsUsd,
      dailyFreeLimit: ctx.dailyFreeLimit,
      dailyFreeEffectiveLimit: ctx.dailyFreeEffectiveLimit,
      dailyFreeUsed: ctx.dailyFreeUsed,
      dailyFreeRemaining: ctx.dailyFreeRemaining,
      label: ctx.label,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(req: NextRequest) {
  if (!isPasscodeRequired()) {
    return NextResponse.json(
      { ok: true, authRequired: false, authenticated: true, role: "std", autoRoute: "lookup" },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const rl = await checkRateLimit(req, { bucket: "auth", maxRequests: 12, windowMs: 15 * 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many failed attempts. Wait ${rl.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec), "Cache-Control": "no-store" } }
    );
  }

  let body: { passcode?: string; clientId?: string; forceEvict?: boolean };
  try {
    body = (await req.json()) as { passcode?: string; clientId?: string; forceEvict?: boolean };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const passcode = typeof body.passcode === "string" ? body.passcode : "";
  const clientId = typeof body.clientId === "string" ? body.clientId : undefined;
  const result = await authenticateWithPasscode({
    passcode,
    clientId,
    forceEvict: Boolean(body.forceEvict),
    ip: getClientIp(req),
    userAgent: req.headers.get("user-agent") || undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: result.error,
        ...(result.conflict
          ? {
              conflict: true,
              activeCount: result.activeCount,
              maxSessions: result.maxSessions,
              oldestJoinedAt: result.oldestJoinedAt,
            }
          : {}),
      },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const isHttps =
    req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const res = NextResponse.json(
    {
      ok: true,
      authenticated: true,
      role: result.role,
      clientId: result.clientId,
      fullName: result.fullName,
      email: result.email,
      planTier: result.planTier,
      passType: result.passType,
      passActive: Boolean(result.passActive),
      passExpiresAt: result.passExpiresAt ?? null,
      maxQueryLimit: result.maxQueryLimit ?? 10000,
      maxBatchSize: result.maxBatchSize ?? 25,
      freeApiKeySlots: result.freeApiKeySlots ?? 0,
      allowedOffers: result.allowedOffers,
      creditsUsd: result.creditsUsd,
      dailyFreeLimit: result.dailyFreeLimit,
      dailyFreeEffectiveLimit: result.dailyFreeEffectiveLimit,
      dailyFreeUsed: result.dailyFreeUsed,
      dailyFreeRemaining: result.dailyFreeRemaining,
      label: result.label,
      autoRoute: result.autoRoute,
      evictedOldest: Boolean(result.evictedOldest),
    },
    { headers: { "Cache-Control": "no-store" } }
  );

  res.cookies.set(SESSION_COOKIE_NAME, result.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });

  return res;
}

export async function DELETE(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  try {
    await revokeSessionByToken(token);
  } catch {
    // Still clear browser session cookie even if DB revoke hits a transient error
  }
  const isHttps =
    req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const res = NextResponse.json(
    { ok: true, authenticated: false },
    { headers: { "Cache-Control": "no-store" } }
  );
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  });
  return res;
}
