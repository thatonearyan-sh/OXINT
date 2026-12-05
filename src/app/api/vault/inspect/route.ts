import { NextRequest, NextResponse } from "next/server";
import {
  computeFreeQuotaState,
  isPassCurrentlyActive,
  resolveSessionFromRequest,
  type AccessKeyDoc,
  type SessionDoc,
} from "@/lib/access-control";
import { listApiKeysForOwner } from "@/lib/api-keys";
import { getMongoDb, hasMongoDb } from "@/lib/mongo";
import { listUserHistoryForOwner, listUserSavedForOwner, type UserHistoryDoc } from "@/lib/user-activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated || ctx.role !== "root") {
    return NextResponse.json(
      { ok: false, error: "Not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!hasMongoDb()) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 });
  }
  const db = await getMongoDb();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Database connection failed." }, { status: 503 });
  }

  // Global activity feed mode across all clients
  if (req.nextUrl.searchParams.get("feed") === "1") {
    const recent = await db
      .collection<UserHistoryDoc>("user_history")
      .find({})
      .sort({ createdAt: -1 })
      .limit(80)
      .project({ responseSnapshot: 0 })
      .toArray();

    return NextResponse.json(
      {
        ok: true,
        feed: recent.map((item) => ({
          id: item._id,
          ownerKeyId: item.ownerKeyId,
          clientId: item.clientId,
          entryType: item.entryType,
          source: item.source,
          action: item.action,
          queryDisplay: item.queryDisplay,
          mode: item.mode || null,
          limit: item.limit || null,
          totalDatabases: item.totalDatabases,
          totalResults: item.totalResults,
          billedCostUsd: item.billedCostUsd,
          upstreamCostUsd: item.upstreamCostUsd,
          usedFreeQuota: item.usedFreeQuota,
          ipHash: item.ipHash,
          userAgentShort: item.userAgentShort,
          hiddenByUser: Boolean(item.hiddenByUser),
          createdAt: item.createdAt.toISOString(),
        })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const keyId = req.nextUrl.searchParams.get("keyId")?.trim();
  if (!keyId) {
    return NextResponse.json({ ok: false, error: "keyId or feed=1 is required." }, { status: 400 });
  }

  const keyDoc = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: keyId });
  if (!keyDoc) {
    return NextResponse.json({ ok: false, error: "Client account not found." }, { status: 404 });
  }

  const now = new Date();
  const [sessions, historyDocs, savedDocs, apiKeys, orders] = await Promise.all([
    db
      .collection<SessionDoc>("sessions")
      .find({ keyId, expiresAt: { $gt: now } })
      .sort({ lastSeenAt: -1 })
      .toArray(),
    listUserHistoryForOwner(keyId, { includeHidden: true, limit: 150 }),
    listUserSavedForOwner(keyId, { includeHidden: true, limit: 200 }),
    listApiKeysForOwner(keyId),
    db
      .collection("orders")
      .find({
        $or: [
          { targetKeyId: keyId },
          ...(keyDoc.clientId ? [{ clientId: keyDoc.clientId }] : []),
          ...(keyDoc.email ? [{ email: keyDoc.email }] : []),
        ],
      })
      .sort({ createdAt: -1 })
      .limit(50)
      .project({ claimTokenDigest: 0, encryptedPasscode: 0, encryptedApiSecret: 0 })
      .toArray(),
  ]);

  let totalSearches = 0;
  let totalBatchSearches = 0;
  let totalTools = 0;
  let totalEnriches = 0;
  let totalDatabasesMatched = 0;
  let totalRecordsReturned = 0;
  let totalCacheHits = 0;
  let totalFreeUnitsUsed = 0;
  let totalBilledUsd = 0;
  let totalUpstreamUsd = 0;
  const queryFreq = new Map<string, number>();

  for (const h of historyDocs) {
    if (h.entryType === "search") {
      totalSearches++;
      if (h.isBatch) totalBatchSearches++;
    } else if (h.entryType === "tool") {
      totalTools++;
    } else if (h.entryType === "enrich") {
      totalEnriches++;
    }
    totalDatabasesMatched += h.totalDatabases || 0;
    totalRecordsReturned += h.totalResults || 0;
    totalCacheHits += h.cacheHits || 0;
    totalFreeUnitsUsed += h.usedFreeQuota || 0;
    totalBilledUsd += h.billedCostUsd || 0;
    totalUpstreamUsd += h.upstreamCostUsd || 0;
    const key = h.queryDisplay.trim();
    if (key) queryFreq.set(key, (queryFreq.get(key) || 0) + 1);
  }

  const topQueries = Array.from(queryFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([query, count]) => ({ query, count }));

  const paidOrders = orders.filter((o) => o.status === "paid");
  const totalOxaPayPaidUsd = paidOrders.reduce((s, o) => s + Number(o.amountUsd || 0), 0);

  const quota = computeFreeQuotaState(keyDoc);
  const passActive = isPassCurrentlyActive(keyDoc);

  return NextResponse.json(
    {
      ok: true,
      account: {
        id: keyDoc._id,
        clientId: keyDoc.clientId || "LEGACY",
        fullName: keyDoc.fullName || keyDoc.label,
        email: keyDoc.email || keyDoc.buyerEmail || "",
        label: keyDoc.label,
        codePreview: keyDoc.codePreview,
        source: keyDoc.source,
        active: keyDoc.active,
        allowedOffers: keyDoc.allowedOffers,
        maxSessions: keyDoc.maxSessions,
        creditsUsd: keyDoc.creditsUsd,
        planTier: keyDoc.planTier || "free",
        passType: keyDoc.passType || "none",
        passActive,
        passExpiresAt: keyDoc.passExpiresAt ? keyDoc.passExpiresAt.toISOString() : null,
        maxQueryLimit: keyDoc.maxQueryLimit ?? 10000,
        maxBatchSize: keyDoc.maxBatchSize ?? 25,
        freeApiKeySlots: keyDoc.freeApiKeySlots ?? 0,
        dailyFreeLimit: quota.dailyFreeLimit,
        dailyFreeEffectiveLimit: quota.dailyFreeEffectiveLimit,
        dailyFreeUsed: quota.dailyFreeUsed,
        dailyFreeRemaining: quota.dailyFreeRemaining,
        createdAt: keyDoc.createdAt.toISOString(),
      },
      metrics: {
        totalActivityEvents: historyDocs.length,
        totalSearches,
        totalBatchSearches,
        totalTools,
        totalEnriches,
        totalDatabasesMatched,
        totalRecordsReturned,
        totalCacheHits,
        totalFreeUnitsUsed,
        totalBilledUsd: Math.round(totalBilledUsd * 1_000_000) / 1_000_000,
        totalUpstreamUsd: Math.round(totalUpstreamUsd * 1_000_000) / 1_000_000,
        grossSearchProfitUsd: Math.round((totalBilledUsd - totalUpstreamUsd) * 1_000_000) / 1_000_000,
        totalOxaPayPaidUsd: Math.round(totalOxaPayPaidUsd * 100) / 100,
        totalOrdersCount: orders.length,
        paidOrdersCount: paidOrders.length,
        totalSavedCount: savedDocs.length,
        activeSavedCount: savedDocs.filter((s) => !s.hiddenByUser).length,
        totalApiKeysCount: apiKeys.length,
        activeSessionsCount: sessions.length,
        lastActivityAt: historyDocs[0]?.createdAt.toISOString() || null,
        topQueries,
      },
      sessions: sessions.map((s) => ({
        sessionId: s._id,
        ipHash: s.ipHash,
        userAgentShort: s.userAgentShort,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      })),
      apiKeys,
      orders,
      savedRecords: savedDocs.map((s) => ({
        id: s.savedId,
        database: s.database,
        query: s.query,
        savedAt: s.savedAt,
        note: s.note || "",
        record: s.record,
        hiddenByUser: Boolean(s.hiddenByUser),
        updatedAt: s.updatedAt.toISOString(),
      })),
      history: historyDocs.map((h) => ({
        id: h._id,
        entryType: h.entryType,
        source: h.source,
        apiKeyId: h.apiKeyId || null,
        action: h.action,
        queryDisplay: h.queryDisplay,
        rawQuery: h.rawQuery,
        mode: h.mode || null,
        limit: h.limit || null,
        isBatch: Boolean(h.isBatch),
        totalDatabases: h.totalDatabases,
        totalResults: h.totalResults,
        cacheHits: h.cacheHits,
        usedFreeQuota: h.usedFreeQuota,
        billedCostUsd: h.billedCostUsd,
        upstreamCostUsd: h.upstreamCostUsd,
        ipHash: h.ipHash,
        userAgentShort: h.userAgentShort,
        hiddenByUser: Boolean(h.hiddenByUser),
        createdAt: h.createdAt.toISOString(),
        responseSnapshot: h.responseSnapshot ?? null,
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
