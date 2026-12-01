import { NextRequest, NextResponse } from "next/server";
import { resolveSessionFromRequest } from "@/lib/access-control";
import { clampLimit, estimateQuery, parseBatchInput, toRetailCostUsd } from "@/lib/query";
import type { EstimateApiResponse, EstimateRequestBody } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: EstimateRequestBody;
  try {
    body = (await req.json()) as EstimateRequestBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const queries = parseBatchInput(body.query ?? "", 250);
  if (queries.length === 0) {
    return NextResponse.json({ ok: false, error: "Query is required." }, { status: 400 });
  }

  const requestedLimit = clampLimit(body.limit);
  const limit =
    ctx.role === "key" && ctx.maxQueryLimit
      ? Math.min(requestedLimit, ctx.maxQueryLimit)
      : requestedLimit;
  const mode = body.mode || "smart";

  const items = queries.map((q) => {
    const raw = estimateQuery(q, limit, mode);
    if (ctx.role !== "key") return raw;
    return {
      ...raw,
      estimatedCostUsd: toRetailCostUsd(raw.estimatedCostUsd),
      quotedCostUsd: toRetailCostUsd(raw.quotedCostUsd),
      potentialSavingsUsd: toRetailCostUsd(raw.potentialSavingsUsd),
    };
  });

  const totalEstimatedCostUsd =
    Math.round(items.reduce((acc, i) => acc + i.estimatedCostUsd, 0) * 1_000_000) / 1_000_000;
  const totalPotentialSavingsUsd =
    Math.round(items.reduce((acc, i) => acc + i.potentialSavingsUsd, 0) * 1_000_000) / 1_000_000;

  const payload: EstimateApiResponse = {
    ok: true,
    count: items.length,
    limit,
    items,
    totalEstimatedCostUsd,
    totalPotentialSavingsUsd,
  };
  return NextResponse.json(payload);
}
