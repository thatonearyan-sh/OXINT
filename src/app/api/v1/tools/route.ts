import { after, NextRequest, NextResponse } from "next/server";
import { reserveKeyCredits } from "@/lib/access-control";
import { generateSyntheticAddresses } from "@/lib/address-gen";
import { recordApiKeyUsage } from "@/lib/api-keys";
import { analyzePan } from "@/lib/pan";
import { recordUserActivity } from "@/lib/user-activity";
import { guardV1ApiRequest } from "@/lib/v1-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const METERED_TOOL_COST_USD = 0.002;

export async function POST(req: NextRequest) {
  const guard = await guardV1ApiRequest(req, true);
  if (!guard.ok) return guard.response;

  const { apiKey, ownerDoc, rateLimit } = guard;

  let body: {
    action?: "pan" | "address";
    pan?: string | string[];
    country?: string;
    state?: string;
    city?: string;
    count?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400, headers: rateLimit.headers });
  }

  if (body.action !== "pan" && body.action !== "address") {
    return NextResponse.json(
      { ok: false, code: "BAD_REQUEST", error: 'action must be "pan" or "address".' },
      { status: 400, headers: rateLimit.headers }
    );
  }

  const requiredScope = body.action === "pan" ? "pan_decoder" : "address_gen";
  if (!apiKey.allowedOffers.includes(requiredScope)) {
    return NextResponse.json(
      { ok: false, code: "FORBIDDEN_API_SCOPE", error: `API key missing "${requiredScope}" scope.` },
      { status: 403, headers: rateLimit.headers }
    );
  }

  let billedUsd = 0;
  let remainingCreditsUsd: number | null = ownerDoc ? ownerDoc.creditsUsd : null;

  if (apiKey.keyType === "metered" && ownerDoc && ownerDoc.creditsUsd !== null) {
    billedUsd = METERED_TOOL_COST_USD;
    const res = await reserveKeyCredits(ownerDoc._id, billedUsd);
    remainingCreditsUsd = res.remainingCreditsUsd;
    if (!res.reserved) {
      return NextResponse.json(
        { ok: false, code: "INSUFFICIENT_CREDITS", error: "Insufficient account balance." },
        { status: 402, headers: rateLimit.headers }
      );
    }
  }

  if (body.action === "pan") {
    const rawList = Array.isArray(body.pan) ? body.pan : [body.pan ?? ""];
    const cleaned = rawList.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean).slice(0, 50);
    if (cleaned.length === 0) {
      return NextResponse.json({ ok: false, error: "Provide pan string or string[]." }, { status: 400, headers: rateLimit.headers });
    }
    const panResults = cleaned.map((p) => analyzePan(p));
    after(async () => {
      await Promise.all([
        recordApiKeyUsage(apiKey._id, billedUsd),
        recordUserActivity({
          req,
          ownerKeyId: apiKey.ownerKeyId,
          clientId: apiKey.clientId,
          entryType: "tool",
          source: "api",
          apiKeyId: apiKey._id,
          action: "pan",
          queryDisplay: cleaned.length > 1 ? `PAN Batch (${cleaned.length})` : `PAN: ${cleaned[0]}`,
          rawQuery: cleaned.length > 1 ? cleaned : cleaned[0],
          totalDatabases: 1,
          totalResults: panResults.filter((r) => r.ok).length,
          billedCostUsd: billedUsd,
          upstreamCostUsd: 0,
          responseSnapshot: { count: panResults.length },
        }),
      ]);
    });
    return NextResponse.json(
      {
        ok: true,
        action: "pan",
        results: panResults,
        billing: { keyType: apiKey.keyType, chargedUsd: billedUsd, remainingBalanceUsd: remainingCreditsUsd },
      },
      { headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
    );
  }

  const addresses = generateSyntheticAddresses({
    countryCode: typeof body.country === "string" ? body.country.toUpperCase() : "IN",
    stateName: typeof body.state === "string" ? body.state : undefined,
    cityName: typeof body.city === "string" ? body.city : undefined,
    count: typeof body.count === "number" ? body.count : 3,
  });

  after(async () => {
    await Promise.all([
      recordApiKeyUsage(apiKey._id, billedUsd),
      recordUserActivity({
        req,
        ownerKeyId: apiKey.ownerKeyId,
        clientId: apiKey.clientId,
        entryType: "tool",
        source: "api",
        apiKeyId: apiKey._id,
        action: "address",
        queryDisplay: `Address Gen (${typeof body.country === "string" ? body.country.toUpperCase() : "IN"} x${addresses.length})`,
        rawQuery: `${body.country || "IN"} / ${body.state || "*"} / ${body.city || "*"}`,
        totalDatabases: 1,
        totalResults: addresses.length,
        billedCostUsd: billedUsd,
        upstreamCostUsd: 0,
        responseSnapshot: { count: addresses.length },
      }),
    ]);
  });

  return NextResponse.json(
    {
      ok: true,
      action: "address",
      count: addresses.length,
      results: addresses,
      billing: { keyType: apiKey.keyType, chargedUsd: billedUsd, remainingBalanceUsd: remainingCreditsUsd },
    },
    { headers: { ...rateLimit.headers, "Cache-Control": "no-store" } }
  );
}
