import crypto from "node:crypto";
import { getSigningSecret } from "./auth.ts";
import { getMongoDb, hasMongoDb } from "./mongo.ts";

interface ChallengePayload {
  id: string;
  ans: number;
  exp: number;
}

export function getTurnstileSiteKey(): string {
  return (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();
}

export function getTurnstileSecretKey(): string {
  return (process.env.TURNSTILE_SECRET_KEY || "").trim();
}

export function isTurnstileEnabled(): boolean {
  return Boolean(getTurnstileSiteKey() && getTurnstileSecretKey());
}

function getAllowedTurnstileHostnames(): Set<string> {
  const configured = (process.env.TURNSTILE_HOSTNAMES || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (configured.length > 0) return new Set(configured);

  const isProd = process.env.VERCEL_ENV === "production";
  if (isProd) {
    return new Set(["oxint.vercel.app"]);
  }
  return new Set(["oxint.vercel.app", "localhost", "127.0.0.1"]);
}

/** Issue a single-use HMAC-signed verification challenge when Turnstile keys are not yet provisioned. */
export function createSignedCaptchaChallenge(): { prompt: string; challengeToken: string } {
  const a = crypto.randomInt(3, 18);
  const b = crypto.randomInt(2, 15);
  const useSub = a > b + 2 && crypto.randomInt(0, 2) === 1;
  const ans = useSub ? a - b : a + b;
  const prompt = useSub ? `What is ${a} − ${b}?` : `What is ${a} + ${b}?`;

  const payload: ChallengePayload = {
    id: crypto.randomBytes(12).toString("hex"),
    ans,
    exp: Math.floor(Date.now() / 1000) + 300,
  };
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`cap:${b64}`)
    .digest("base64url");
  return { prompt, challengeToken: `${b64}.${sig}` };
}

export function verifySignedChallengePayload(token: string, rawAnswer: string): ChallengePayload | null {
  const parts = token.trim().split(".");
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  if (!b64 || !sig) return null;

  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`cap:${b64}`)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  let parsed: ChallengePayload;
  try {
    parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as ChallengePayload;
  } catch {
    return null;
  }

  if (
    !parsed ||
    typeof parsed.id !== "string" ||
    typeof parsed.ans !== "number" ||
    typeof parsed.exp !== "number" ||
    parsed.exp < Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  const numericAnswer = Number(rawAnswer.trim());
  if (!Number.isFinite(numericAnswer) || numericAnswer !== parsed.ans) {
    return null;
  }

  return parsed;
}

export async function verifyHumanSubmission(params: {
  turnstileToken?: string;
  expectedAction?: string;
  challengeToken?: string;
  challengeAnswer?: string;
  remoteIp?: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (isTurnstileEnabled()) {
    const token = (params.turnstileToken || "").trim();
    if (!token || token.length > 2048) {
      return { ok: false, error: "Complete the Cloudflare security check." };
    }
    try {
      const form = new URLSearchParams();
      form.set("secret", getTurnstileSecretKey());
      form.set("response", token);
      if (params.remoteIp && params.remoteIp !== "local") {
        form.set("remoteip", params.remoteIp);
      }
      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return { ok: false, error: "Security verification service unavailable. Retry shortly." };
      }
      const data = (await res.json()) as {
        success?: boolean;
        action?: string;
        hostname?: string;
      };
      if (!data.success) {
        return { ok: false, error: "Verification expired or failed. Please try again." };
      }
      if (params.expectedAction && data.action && data.action !== params.expectedAction) {
        return { ok: false, error: "Verification action mismatch. Reload and retry." };
      }
      if (data.hostname) {
        const host = data.hostname.toLowerCase();
        const allowed = getAllowedTurnstileHostnames();
        const isPreviewVercel =
          process.env.VERCEL_ENV === "preview" && host.endsWith(".vercel.app");
        if (!allowed.has(host) && !isPreviewVercel) {
          return { ok: false, error: "Verification hostname not permitted." };
        }
      }
      return { ok: true };
    } catch {
      return { ok: false, error: "Verification service unreachable. Try again." };
    }
  }

  // Fallback HMAC single-use challenge when Turnstile keys aren't configured
  const payload = verifySignedChallengePayload(
    params.challengeToken || "",
    params.challengeAnswer || ""
  );
  if (!payload) {
    return { ok: false, error: "Human verification failed. Solve the check carefully." };
  }

  if (hasMongoDb()) {
    const db = await getMongoDb();
    if (db) {
      try {
        const col = db.collection<{ _id: string; expiresAt: Date }>("used_captchas");
        const existing = await col.findOne({ _id: payload.id });
        if (existing) {
          return { ok: false, error: "Verification challenge already used. Refresh the check." };
        }
        await col.insertOne({ _id: payload.id, expiresAt: new Date(payload.exp * 1000) });
      } catch {
        return { ok: false, error: "Verification replay detected. Refresh and try again." };
      }
    }
  }

  return { ok: true };
}
