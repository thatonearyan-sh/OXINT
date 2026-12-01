import { NextRequest, NextResponse } from "next/server";
import {
  isValidEmail,
  normalizeClientId,
  normalizeEmail,
  rotateAccessKeyPasscode,
  type AccessKeyDoc,
} from "@/lib/access-control";
import { checkRateLimit, getClientIp } from "@/lib/auth";
import { verifyHumanSubmission } from "@/lib/captcha";
import { hasResendConfigured, sendResendEmail } from "@/lib/email";
import { getMongoDb, hasMongoDb } from "@/lib/mongo";
import { CONTACT, getSiteUrl } from "@/lib/seo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(req, {
    bucket: "recover",
    maxRequests: 5,
    windowMs: 15 * 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many recovery requests. Retry in ${rl.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec), "Cache-Control": "no-store" } }
    );
  }

  let body: {
    email?: string;
    clientId?: string;
    turnstileToken?: string;
    challengeToken?: string;
    challengeAnswer?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  const ip = getClientIp(req);
  const human = await verifyHumanSubmission({
    turnstileToken: body.turnstileToken,
    expectedAction: "recover",
    challengeToken: body.challengeToken,
    challengeAnswer: body.challengeAnswer,
    remoteIp: ip,
  });
  if (!human.ok) {
    return NextResponse.json(
      { ok: false, code: "CAPTCHA_FAILED", error: human.error || "Complete human verification." },
      { status: 400 }
    );
  }

  const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
  const clientId = normalizeClientId(typeof body.clientId === "string" ? body.clientId : "");
  if (!isValidEmail(email)) {
    return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
  }

  if (!hasResendConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: `Automated email recovery is not active yet. Contact ${CONTACT.support} or ${CONTACT.telegramLabel} with your Client ID / Order ID.`,
      },
      { status: 503 }
    );
  }

  if (hasMongoDb()) {
    const db = await getMongoDb();
    if (db) {
      const match = await db.collection<AccessKeyDoc>("access_keys").findOne(
        {
          $or: [{ email }, { buyerEmail: email }],
          active: true,
          ...(clientId ? { clientId } : {}),
        },
        { sort: { creditsUsd: -1, createdAt: -1 } }
      );

      if (match) {
        const rotated = await rotateAccessKeyPasscode(match._id);
        const siteUrl = getSiteUrl();
        const resolvedCid = match.clientId || "CLIENT";
        await sendResendEmail({
          to: email,
          subject: `OXINT Recovered Passcode (${resolvedCid})`,
          html: `<div style="font-family:sans-serif;max-width:560px;padding:20px;background:#FFFCF5;border:1px solid #DFD9CC;border-radius:12px;color:#233440;">
            <h2 style="margin:0 0 12px;">Your Recovered OXINT Credentials</h2>
            <p>A passcode reset was requested from our sign-in recovery page. Here are your active login details:</p>
            <div style="padding:12px 14px;background:#F5F1E8;border-radius:8px;font-family:monospace;">
              <div><strong>Client ID:</strong> ${resolvedCid}</div>
              <div style="margin-top:6px;"><strong>New Passcode:</strong> ${rotated.passcode}</div>
            </div>
            <p style="margin-top:14px;"><a href="${siteUrl}" style="color:#2E443D;font-weight:700;">Open OXINT Login →</a></p>
            <p style="font-size:12px;color:#52616B;">Need help? ${CONTACT.support} · ${CONTACT.telegramLabel}</p>
          </div>`,
          text: [
            `Recovered OXINT Credentials`,
            `Client ID: ${resolvedCid}`,
            `New Passcode: ${rotated.passcode}`,
            `Sign in: ${siteUrl}`,
            `Support: ${CONTACT.support} | ${CONTACT.telegramLabel}`,
          ].join("\n"),
        }).catch(() => undefined);
      }
    }
  }

  return NextResponse.json(
    {
      ok: true,
      message: "If an active account matches that email, your fresh Client ID and Passcode have been sent.",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
