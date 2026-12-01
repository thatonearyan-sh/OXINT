import { NextResponse } from "next/server";
import {
  createSignedCaptchaChallenge,
  getTurnstileSiteKey,
  isTurnstileEnabled,
} from "@/lib/captcha";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (isTurnstileEnabled()) {
    return NextResponse.json(
      { ok: true, mode: "turnstile", siteKey: getTurnstileSiteKey() },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const challenge = createSignedCaptchaChallenge();
  return NextResponse.json(
    {
      ok: true,
      mode: "challenge",
      prompt: challenge.prompt,
      challengeToken: challenge.challengeToken,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
