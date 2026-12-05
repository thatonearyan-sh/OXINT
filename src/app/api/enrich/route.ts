import { NextRequest } from "next/server";
import { executeAccountEnrichment } from "@/lib/account-enrich-handler";
export const runtime = "nodejs";
export const maxDuration = 25;
export async function POST(req: NextRequest) { return executeAccountEnrichment(req); }
