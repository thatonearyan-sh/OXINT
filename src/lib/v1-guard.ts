import { NextRequest, NextResponse } from "next/server";
import type { AccessKeyDoc } from "./access-control.ts";
import {
  authenticateDeveloperApiKey,
  enforceApiKeyRateLimits,
  sanitizeApiKeyDoc,
  type ApiKeyDoc,
  type ApiRateLimitOutcome,
} from "./api-keys.ts";

export type GuardSuccess = {
  ok: true;
  apiKey: ApiKeyDoc;
  ownerDoc: AccessKeyDoc | null;
  rateLimit: ApiRateLimitOutcome;
};

export type GuardFailure = {
  ok: false;
  response: NextResponse;
};

/** Shared authentication + 4-window rate-limit gate across all /api/v1/* endpoints. */
export async function guardV1ApiRequest(
  req: NextRequest,
  checkLimits = true
): Promise<GuardSuccess | GuardFailure> {
  const auth = await authenticateDeveloperApiKey(req);
  if (!auth.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: auth.code, error: auth.error },
        { status: auth.status, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  if (!checkLimits) {
    return {
      ok: true,
      apiKey: auth.apiKey,
      ownerDoc: auth.ownerDoc,
      rateLimit: {
        allowed: true,
        retryAfterSec: 0,
        remainingSec: 3,
        remainingMin: 120,
        remainingHour: 600,
        remainingDay: 4500,
        headers: {},
      },
    };
  }

  const rl = await enforceApiKeyRateLimits(auth.apiKey._id);
  if (!rl.allowed) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: "API_RATE_LIMIT",
          window: rl.failedWindow,
          retryAfterSec: rl.retryAfterSec,
          error: `Rate limit exceeded on ${rl.failedWindow} window. Retry in ${rl.retryAfterSec}s.`,
          rateLimit: sanitizeApiKeyDoc(auth.apiKey),
        },
        {
          status: 429,
          headers: {
            ...rl.headers,
            "Cache-Control": "no-store",
          },
        }
      ),
    };
  }

  return {
    ok: true,
    apiKey: auth.apiKey,
    ownerDoc: auth.ownerDoc,
    rateLimit: rl,
  };
}
