import { NextRequest, NextResponse } from "next/server";
import { normalizeReferralCode, resolveSessionFromRequest } from "@/lib/access-control";
import { checkRateLimit } from "@/lib/auth";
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
  if (!authenticatedKey) return NextResponse.json({ok:false,error:"Sign in to your OXINT account before redeeming a voucher."},{status:401,headers:{"Cache-Control":"no-store"}});

  const ref = normalizeReferralCode(typeof body.referralCode === "string" ? body.referralCode : undefined);
  const result = await redeemVoucherCode({
    code: typeof body.code === "string" ? body.code : "",
    sessionKeyId: authenticatedKey ? session.keyId : undefined,
    sessionClientId: authenticatedKey ? session.clientId : undefined,
    fullName: session.fullName,
    email: session.email || "",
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
