import { after, NextRequest, NextResponse } from "next/server";
import { registerFreeClientAccount, isValidEmail, normalizeEmail } from "@/lib/access-control";
import { checkRateLimit, getClientIp, SESSION_COOKIE_NAME } from "@/lib/auth";
import { verifyHumanSubmission } from "@/lib/captcha";
import { sendWelcomeRegistrationEmail } from "@/lib/email";
import { getMongoDb } from "@/lib/mongo";
import { reserveSignup } from "@/lib/signup-protection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(req, {
    bucket: "register",
    maxRequests: 10,
    windowMs: 60 * 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many signups from this network. Retry in ${rl.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec), "Cache-Control": "no-store" } }
    );
  }

  let body: {
    fullName?: string;
    email?: string;
    referralCode?: string;
    turnstileToken?: string;
    challengeToken?: string;
    challengeAnswer?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const ip = getClientIp(req);
  const human = await verifyHumanSubmission({
    turnstileToken: body.turnstileToken,
    expectedAction: "register",
    challengeToken: body.challengeToken,
    challengeAnswer: body.challengeAnswer,
    remoteIp: ip,
  });
  if (!human.ok) {
    return NextResponse.json(
      { ok: false, code: "CAPTCHA_FAILED", error: human.error || "Human verification failed." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  if (!isValidEmail(email) || fullName.length < 2) return NextResponse.json({ok:false,error:"Enter your name and a valid email address."},{status:400,headers:{"Cache-Control":"no-store"}});
  const db=await getMongoDb();
  if (!db) return NextResponse.json({ok:false,error:"Account creation is temporarily unavailable."},{status:503,headers:{"Cache-Control":"no-store"}});
  let reservation: Awaited<ReturnType<typeof reserveSignup>> | undefined;
  try {
    const existing = await db.collection("access_keys").findOne({email,source:"free"});
    if(existing) return NextResponse.json({ok:false,error:"A free account is already registered with this email. Sign in instead."},{status:409,headers:{"Cache-Control":"no-store"}});
    reservation = await reserveSignup(db,ip,email);
    const registered = await registerFreeClientAccount({
      fullName: typeof body.fullName === "string" ? body.fullName : "",
      email: typeof body.email === "string" ? body.email : "",
      referralCode: typeof body.referralCode === "string" ? body.referralCode : undefined,
      ip,
      userAgent: req.headers.get("user-agent") || undefined,
    });

    await reservation.commit();
    reservation=undefined;
    const isHttps =
      req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
    const res = NextResponse.json(
      {
        ok: true,
        authenticated: true,
        role: "key",
        clientId: registered.key.clientId,
        fullName: registered.key.fullName,
        email: registered.key.email,
        passcode: registered.passcode,
        planTier: "free",
        passType: "none",
        passActive: false,
        maxQueryLimit: 100,
        maxBatchSize: 1,
        freeApiKeySlots: 0,
        allowedOffers: registered.key.allowedOffers,
        creditsUsd: registered.key.creditsUsd,
        dailyFreeLimit: registered.key.dailyFreeLimit ?? null,
        dailyFreeEffectiveLimit: registered.dailyFreeEffectiveLimit,
        dailyFreeUsed: 0,
        dailyFreeRemaining: registered.dailyFreeRemaining,
        label: registered.key.fullName,
        autoRoute: "lookup",
      },
      { headers: { "Cache-Control": "no-store" } }
    );

    res.cookies.set(SESSION_COOKIE_NAME, registered.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    if (registered.key.email) {
      after(() =>
        sendWelcomeRegistrationEmail({
          to: registered.key.email!,
          fullName: registered.key.fullName || "Investigator",
          clientId: registered.key.clientId || "CLIENT",
          passcode: registered.passcode,
          dailyFreeLimit: registered.dailyFreeEffectiveLimit,
        })
      );
    }

    return res;
  } catch (err) {
    if (reservation) await reservation.rollback().catch(() => undefined);
    const message = err instanceof Error ? err.message : "";
    const limited = message.includes("network has reached its signup limit");
    const duplicate = message.includes("already registered with this email");
    return NextResponse.json(
      { ok: false, error: limited || duplicate ? message : "Could not create your account. Please try again." },
      { status: limited ? 429 : duplicate ? 409 : 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
