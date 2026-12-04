import { timingSafeEqual } from "node:crypto";
import { recoverAbandoned } from "@/lib/api-billing";
import { dispatchWebhook } from "@/lib/api-webhooks";
import { database } from "@/lib/v1-guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  const provided = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from("Bearer " + (process.env.CRON_SECRET || ""));
  if (!process.env.CRON_SECRET || provided.length !== expected.length || !timingSafeEqual(expected, provided)) return Response.json({ ok: false }, { status: 401, headers });
  try {
    const db = await database();
    const deadline = Date.now() + 43000;
    await recoverAbandoned(db);
    while (Date.now() < deadline) {
      const worked = await Promise.all(Array.from({ length: 4 }, () => dispatchWebhook(db)));
      if (worked.every(v => !v)) break;
    }
    return Response.json({ ok: true }, { headers });
  } catch { return Response.json({ ok: false }, { status: 503, headers }); }
}
