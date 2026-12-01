import { NextRequest, NextResponse } from "next/server";
import { resolveSessionFromRequest } from "@/lib/access-control";
import { buildMarkdownDossier, resultsToCredsTxt, resultsToCsv } from "@/lib/export";
import type { NormalizedQueryResult } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ExportRequestBody {
  format?: "csv" | "json" | "md" | "txt";
  results?: NormalizedQueryResult[];
  filename?: string;
}

export async function POST(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role === "key" && !ctx.allowedOffers.includes("exports")) {
    return NextResponse.json({ ok: false, error: "Exports not included in your plan." }, { status: 403 });
  }

  let body: ExportRequestBody;
  try {
    body = (await req.json()) as ExportRequestBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const results = Array.isArray(body.results) ? body.results : [];
  if (results.length === 0) {
    return NextResponse.json({ ok: false, error: "No results provided to export." }, { status: 400 });
  }

  const fmt = body.format === "json" || body.format === "md" || body.format === "txt" ? body.format : "csv";
  const baseName = (body.filename || "oxint-export").replace(/[^a-zA-Z0-9_-]/g, "_");

  if (fmt === "json") {
    return new NextResponse(JSON.stringify(results, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${baseName}.json"`,
      },
    });
  }

  if (fmt === "md") {
    return new NextResponse(buildMarkdownDossier(results), {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${baseName}.md"`,
      },
    });
  }

  if (fmt === "txt") {
    return new NextResponse(resultsToCredsTxt(results), {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${baseName}-creds.txt"`,
      },
    });
  }

  const csvContent = resultsToCsv(results, true);
  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${baseName}.csv"`,
    },
  });
}
