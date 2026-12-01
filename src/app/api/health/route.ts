import { NextResponse } from "next/server";
import { hasResendConfigured } from "@/lib/email";
import { getMongoDb, hasMongoDb } from "@/lib/mongo";
import { API_RATE_LIMIT_WINDOWS } from "@/lib/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  let dbHealthy = false;
  let dbPingMs: number | null = null;

  if (hasMongoDb()) {
    try {
      const db = await getMongoDb();
      if (db) {
        await db.command({ ping: 1 });
        dbHealthy = true;
        dbPingMs = Date.now() - started;
      }
    } catch {
      dbHealthy = false;
    }
  }

  return NextResponse.json(
    {
      ok: dbHealthy || !hasMongoDb(),
      service: "oxint-api",
      checkedAt: new Date().toISOString(),
      dbHealthy,
      dbPingMs,
      oxapayConfigured: Boolean((process.env.OXAPAY_MERCHANT_API_KEY || "").trim()),
      emailConfigured: hasResendConfigured(),
      turnstileConfigured: Boolean(
        (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim() &&
          (process.env.TURNSTILE_SECRET_KEY || "").trim()
      ),
      apiRateLimits: API_RATE_LIMIT_WINDOWS,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
