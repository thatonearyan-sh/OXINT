import { NextRequest, NextResponse } from "next/server";
import { sanitizeApiKeyDoc } from "@/lib/api-keys";
import { API_RATE_LIMIT_WINDOWS, creditsToApproxSearches } from "@/lib/offers";
import { guardV1ApiRequest } from "@/lib/v1-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await guardV1ApiRequest(req, false);
  if (!guard.ok) return guard.response;

  const owner = guard.ownerDoc;
  const creditsUsd = owner ? owner.creditsUsd : null;

  return NextResponse.json(
    {
      ok: true,
      apiKey: sanitizeApiKeyDoc(guard.apiKey),
      account: {
        clientId: guard.apiKey.clientId,
        creditsUsd,
        approxSearchesLeft: creditsUsd !== null ? creditsToApproxSearches(creditsUsd) : null,
        active: owner ? owner.active : true,
      },
      rateLimits: API_RATE_LIMIT_WINDOWS,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
