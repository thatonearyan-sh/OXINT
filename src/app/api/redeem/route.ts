import { NextRequest, NextResponse } from "next/server";
import { isValidEmail, normalizeEmail, normalizeReferralCode, resolveSessionFromRequest } from "@/lib/access-control";
import { checkRateLimit, getClientIp } from "@/lib/auth";
import { verifyHumanSubmission } from "@/lib/captcha";
import { redeemVoucherCode } from "@/lib/vouchers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(req, {
    bucket: "voucher-redeem",
    maxRequests: 15,
    windowMs: 15 * 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many redeem attempts. Retry in ${rl.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec), "Cache-Control": "no-store" } }
    );
  }

  let body: {
    code?: string;
    fullName?: string;
    email?: string;
    apiKeyName?: string;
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

  const session = await resolveSessionFromRequest(req);
  const authenticatedKey = session.authenticated && session.role === "key" && session.keyId;

  let cleanName = "";
  let cleanEmail = session.email || "";
  if (!authenticatedKey) {
    cleanName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 80) : "";
    cleanEmail = normalizeEmail(typeof body.email === "string" ? body.email : "");
    if (cleanName.length < 2) {
      return NextResponse.json({ ok: false, error: "Full Name is required to issue account credentials." }, { status: 400 });
    }
    if (!isValidEmail(cleanEmail)) {
      return NextResponse.json({ ok: false, error: "Valid Email is required for recovery & receipt." }, { status: 400 });
    }
    const human = await verifyHumanSubmission({
      turnstileToken: body.turnstileToken,
      expectedAction: "checkout",
      challengeToken: body.challengeToken,
      challengeAnswer: body.challengeAnswer,
      remoteIp: getClientIp(req),
    });
    if (!human.ok) {
      return NextResponse.json(
        { ok: false, code: "CAPTCHA_FAILED", error: human.error || "Complete security verification." },
        { status: 400 }
      );
    }
  }

  const ref = normalizeReferralCode(typeof body.referralCode === "string" ? body.referralCode : undefined);
  const result = await redeemVoucherCode({
    code: typeof body.code === "string" ? body.code : "",
    sessionKeyId: authenticatedKey ? session.keyId : undefined,
    sessionClientId: authenticatedKey ? session.clientId : undefined,
    fullName: cleanName || session.fullName,
    email: cleanEmail,
    apiKeyName: typeof body.apiKeyName === "string" ? body.apiKeyName : undefined,
    referralCode: ref || undefined,
  });

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json(
    {
      ...result,
      status: "paid",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
