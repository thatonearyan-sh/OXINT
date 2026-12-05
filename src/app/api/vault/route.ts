import { NextRequest, NextResponse } from "next/server";
import {
  adjustAccessKeyCredits,
  createAccessKeyRecord,
  deleteAccessKeyRecord,
  getGlobalFreeDailyLimit,
  kickAllKeySessions,
  kickSessionById,
  listAccessKeysWithSessions,
  resolveSessionFromRequest,
  rotateAccessKeyPasscode,
  updateAccessKeyRecord,
} from "@/lib/access-control";
import { getMongoDb, hasMongoDb } from "@/lib/mongo";
import { probeUpstreamChannel } from "@/lib/leakosint";
import { getUpstreamHealthSnapshot } from "@/lib/upstream-health";
import { ALL_OFFER_IDS, sanitizeOffers, type OfferId } from "@/lib/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireRoot(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated || ctx.role !== "root") {
    return null;
  }
  return ctx;
}

export async function GET(req: NextRequest) {
  const ctx = await requireRoot(req);
  if (!ctx) {
    return NextResponse.json(
      { ok: false, error: "Not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const [keys, upstreamHealth] = await Promise.all([listAccessKeysWithSessions(), getUpstreamHealthSnapshot()]);
  let freeUsage: { since: string; signups24h: number; freeUnitsToday: number; loggedUpstreamUsd: number; alertUsd: number | null; alert: boolean } | null = null;
  let orders: Record<string, unknown>[] = [];
  let referrals: { code: string; signups: number; paidOrders: number; revenueUsd: number }[] = [];
  if (hasMongoDb()) {
    const db = await getMongoDb();
    if (db) {
      const now = new Date();
      const utcStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const configuredAlert = Number(process.env.FREE_USAGE_ALERT_USD);
      const alertUsd = Number.isFinite(configuredAlert) && configuredAlert > 0 ? configuredAlert : null;
      const [signups24h, usage] = await Promise.all([
        db.collection("access_keys").countDocuments({ source: "free", createdAt: { $gte: new Date(now.getTime() - 86_400_000) } }),
        db.collection("user_history").aggregate<{ _id: null; units: number; cost: number }>([
          { $match: { createdAt: { $gte: utcStart }, usedFreeQuota: { $gt: 0 } } },
          { $group: { _id: null, units: { $sum: "$usedFreeQuota" }, cost: { $sum: "$upstreamCostUsd" } } },
        ]).toArray(),
      ]);
      const loggedUpstreamUsd = Math.round((usage[0]?.cost || 0) * 1_000_000) / 1_000_000;
      freeUsage = { since: utcStart.toISOString(), signups24h, freeUnitsToday: usage[0]?.units || 0,
        loggedUpstreamUsd, alertUsd, alert: alertUsd !== null && loggedUpstreamUsd >= alertUsd };
      const [recentOrders, refKeys, refOrders] = await Promise.all([
        db
          .collection("orders")
          .find({})
          .sort({ createdAt: -1 })
          .limit(30)
          .project({ claimTokenDigest: 0, encryptedPasscode: 0, encryptedApiSecret: 0 })
          .toArray(),
        db
          .collection("access_keys")
          .aggregate<{ _id: string; signups: number }>([
            { $match: { referralCode: { $exists: true, $nin: [null, ""] } } },
            { $group: { _id: "$referralCode", signups: { $sum: 1 } } },
          ])
          .toArray(),
        db
          .collection("orders")
          .aggregate<{ _id: string; paidOrders: number; revenueUsd: number }>([
            { $match: { referralCode: { $exists: true, $nin: [null, ""] }, status: "paid" } },
            { $group: { _id: "$referralCode", paidOrders: { $sum: 1 }, revenueUsd: { $sum: "$amountUsd" } } },
          ])
          .toArray(),
      ]);
      orders = recentOrders;
      const refMap = new Map<string, { code: string; signups: number; paidOrders: number; revenueUsd: number }>();
      for (const rk of refKeys) {
        refMap.set(rk._id, { code: rk._id, signups: rk.signups, paidOrders: 0, revenueUsd: 0 });
      }
      for (const ro of refOrders) {
        const cur = refMap.get(ro._id) || { code: ro._id, signups: 0, paidOrders: 0, revenueUsd: 0 };
        cur.paidOrders = ro.paidOrders;
        cur.revenueUsd = Math.round(ro.revenueUsd * 100) / 100;
        refMap.set(ro._id, cur);
      }
      referrals = Array.from(refMap.values()).sort((a, b) => b.revenueUsd - a.revenueUsd || b.signups - a.signups);
    }
  }

  return NextResponse.json(
    {
      ok: true,
      mongoReady: hasMongoDb(),
      globalFreeDailyLimit: getGlobalFreeDailyLimit(),
      freeUsage,
      keys,
      orders,
      referrals,
      upstreamHealth,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const ctx = await requireRoot(req);
  if (!ctx) {
    return NextResponse.json(
      { ok: false, error: "Not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: {
    fullName?: string;
    email?: string;
    clientId?: string;
    label?: string;
    customPasscode?: string;
    allowedOffers?: unknown;
    maxSessions?: number;
    creditsUsd?: number | null;
    dailyFreeLimit?: number | null;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  const offers: OfferId[] = sanitizeOffers(body.allowedOffers);
  if (offers.length === 0) {
    return NextResponse.json({ ok: false, error: "Select at least one offer checkbox." }, { status: 400 });
  }

  try {
    const created = await createAccessKeyRecord({
      fullName: typeof body.fullName === "string" ? body.fullName : undefined,
      email: typeof body.email === "string" ? body.email : undefined,
      clientId: typeof body.clientId === "string" ? body.clientId : undefined,
      label: typeof body.label === "string" ? body.label : undefined,
      customPasscode: typeof body.customPasscode === "string" ? body.customPasscode : undefined,
      allowedOffers: offers.length > 0 ? offers : [...ALL_OFFER_IDS],
      maxSessions: typeof body.maxSessions === "number" ? body.maxSessions : 2,
      creditsUsd: typeof body.creditsUsd === "number" ? body.creditsUsd : null,
      dailyFreeLimit: typeof body.dailyFreeLimit === "number" ? body.dailyFreeLimit : null,
      source: "vault",
    });
    return NextResponse.json(
      { ok: true, key: created.key, passcode: created.passcode },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Could not create passcode." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const ctx = await requireRoot(req);
  if (!ctx) {
    return NextResponse.json(
      { ok: false, error: "Not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: {
    keyId?: string;
    fullName?: string;
    email?: string;
    label?: string;
    clientId?: string;
    active?: boolean;
    allowedOffers?: unknown;
    maxSessions?: number;
    creditsUsd?: number | null;
    adjustCreditsUsd?: number;
    planTier?: string;
    passType?: "none" | "weekly" | "monthly" | "yearly" | "lifetime";
    passDays?: number | null;
    passDailyLimit?: number | null;
    maxQueryLimit?: number;
    maxBatchSize?: number;
    freeApiKeySlots?: number;
    dailyFreeLimit?: number | null;
    resetDailyFreeUsed?: boolean;
    rotatePasscode?: boolean;
    customPasscode?: string;
    kickAllSessions?: boolean;
    action?: string;
    channel?: "app" | "personal";
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  if (body.action === "probeUpstream") {
    try {
      const ch = body.channel === "personal" ? "personal" : "app";
      const probe = await probeUpstreamChannel(ch);
      const upstreamHealth = await getUpstreamHealthSnapshot();
      return NextResponse.json({ ok: true, probe, upstreamHealth }, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "Probe failed." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  if (!body.keyId) {
    return NextResponse.json({ ok: false, error: "keyId required." }, { status: 400 });
  }

  try {
    let rotatedPasscode: string | undefined;
    let adjustedCredits: number | undefined;

    if (typeof body.adjustCreditsUsd === "number" && body.adjustCreditsUsd !== 0) {
      adjustedCredits = await adjustAccessKeyCredits(body.keyId, body.adjustCreditsUsd);
    }

    if (body.rotatePasscode) {
      const rotated = await rotateAccessKeyPasscode(body.keyId, body.customPasscode);
      rotatedPasscode = rotated.passcode;
    }

    if (body.kickAllSessions) {
      await kickAllKeySessions(body.keyId);
    }

    await updateAccessKeyRecord({
      keyId: body.keyId,
      ...(typeof body.fullName === "string" ? { fullName: body.fullName } : {}),
      ...(typeof body.email === "string" ? { email: body.email } : {}),
      ...(typeof body.label === "string" ? { label: body.label } : {}),
      ...(typeof body.clientId === "string" ? { clientId: body.clientId } : {}),
      ...(typeof body.active === "boolean" ? { active: body.active } : {}),
      ...(Array.isArray(body.allowedOffers) ? { allowedOffers: sanitizeOffers(body.allowedOffers) } : {}),
      ...(typeof body.maxSessions === "number" ? { maxSessions: body.maxSessions } : {}),
      ...(body.creditsUsd !== undefined ? { creditsUsd: body.creditsUsd } : {}),
      ...(typeof body.planTier === "string" ? { planTier: body.planTier } : {}),
      ...(body.passType !== undefined ? { passType: body.passType } : {}),
      ...(body.passDays !== undefined
        ? {
            passExpiresAt:
              body.passDays === null || body.passDays <= 0
                ? null
                : new Date(Date.now() + body.passDays * 86_400_000),
          }
        : {}),
      ...(body.passDailyLimit !== undefined ? { passDailyLimit: body.passDailyLimit } : {}),
      ...(typeof body.maxQueryLimit === "number" ? { maxQueryLimit: body.maxQueryLimit } : {}),
      ...(typeof body.maxBatchSize === "number" ? { maxBatchSize: body.maxBatchSize } : {}),
      ...(typeof body.freeApiKeySlots === "number" ? { freeApiKeySlots: body.freeApiKeySlots } : {}),
      ...(body.dailyFreeLimit !== undefined ? { dailyFreeLimit: body.dailyFreeLimit } : {}),
      ...(body.resetDailyFreeUsed ? { resetDailyFreeUsed: true } : {}),
    });

    return NextResponse.json(
      {
        ok: true,
        ...(rotatedPasscode ? { passcode: rotatedPasscode } : {}),
        ...(adjustedCredits !== undefined ? { creditsUsd: adjustedCredits } : {}),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Update failed." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const ctx = await requireRoot(req);
  if (!ctx) {
    return NextResponse.json(
      { ok: false, error: "Not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: { keyId?: string; sessionId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  try {
    if (body.sessionId) {
      await kickSessionById(body.sessionId);
    } else if (body.keyId) {
      await deleteAccessKeyRecord(body.keyId);
    } else {
      return NextResponse.json({ ok: false, error: "Provide keyId or sessionId." }, { status: 400 });
    }
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Delete failed." },
      { status: 400 }
    );
  }
}
