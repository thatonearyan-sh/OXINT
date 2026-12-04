import type { UsageEvent } from "./api-usage.ts";
import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { getClientIp } from "./auth.ts";
import { getMongoDb, hasMongoDb } from "./mongo.ts";
import type { QueryMode, SearchApiResponse } from "./types.ts";

export type ActivityEntryType = "search" | "tool" | "enrich";
export type ActivitySource = "web" | "api";

export interface UserHistoryDoc {
  _id: string;
  ownerKeyId: string;
  clientId: string;
  entryType: ActivityEntryType;
  source: ActivitySource;
  apiKeyId?: string | null;
  action: string;
  queryDisplay: string;
  rawQuery: string | string[];
  mode?: QueryMode;
  limit?: number;
  isBatch?: boolean;
  totalDatabases: number;
  totalResults: number;
  cacheHits: number;
  usedFreeQuota: number;
  billedCostUsd: number;
  upstreamCostUsd: number;
  ipHash: string;
  userAgentShort: string;
  hiddenByUser?: boolean;
  responseSnapshot?: SearchApiResponse | Record<string, unknown> | null;
  createdAt: Date;
}

export interface UserSavedDoc {
  _id: string;
  ownerKeyId: string;
  clientId: string;
  savedId: string;
  database: string;
  query: string;
  savedAt: string;
  record: Record<string, unknown>;
  note: string;
  hiddenByUser?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function extractRequestMeta(req?: NextRequest): { ipHash: string; userAgentShort: string } {
  if (!req) return { ipHash: "internal", userAgentShort: "api" };
  const ip = getClientIp(req);
  const ipHash = crypto.createHash("sha256").update(ip).digest("hex").slice(0, 12);
  const ua = (req.headers.get("user-agent") || "unknown").trim();
  const userAgentShort = ua.length > 80 ? `${ua.slice(0, 77)}...` : ua;
  return { ipHash, userAgentShort };
}

/** Compact search snapshot so MongoDB storage stays lightweight while preserving full browsable records. */
export function compactSearchResponseForDb(res: SearchApiResponse): SearchApiResponse {
  return {
    ...res,
    results: res.results.slice(0, 12).map((item) => ({
      ...item,
      databases: item.databases.slice(0, 12).map((db) => ({
        ...db,
        records: db.records.slice(0, 20),
      })),
    })),
  };
}

export async function recordUserActivity(input: {
  telemetry?: UsageEvent;
  req?: NextRequest;
  ownerKeyId: string;
  clientId: string;
  entryType: ActivityEntryType;
  source: ActivitySource;
  apiKeyId?: string | null;
  action: string;
  queryDisplay: string;
  rawQuery: string | string[];
  mode?: QueryMode;
  limit?: number;
  isBatch?: boolean;
  totalDatabases?: number;
  totalResults?: number;
  cacheHits?: number;
  usedFreeQuota?: number;
  billedCostUsd?: number;
  upstreamCostUsd?: number;
  responseSnapshot?: SearchApiResponse | Record<string, unknown> | null;
}): Promise<void> {
  if (!hasMongoDb()) return;
  try {
    const db = await getMongoDb();
    if (!db) return;
    const { ipHash, userAgentShort } = extractRequestMeta(input.req);
    const id = input.telemetry?.requestId ?? `UH_${crypto.randomBytes(8).toString("hex")}`;

    let snapshot = input.responseSnapshot ?? null;
    if (snapshot && "results" in snapshot && Array.isArray((snapshot as SearchApiResponse).results)) {
      snapshot = compactSearchResponseForDb(snapshot as SearchApiResponse);
    }

    const doc: UserHistoryDoc = {
      ...input.telemetry,
      _id: id,
      ownerKeyId: input.ownerKeyId || "global",
      clientId: input.clientId || "GLOBAL",
      entryType: input.entryType,
      source: input.source,
      ...(input.apiKeyId ? { apiKeyId: input.apiKeyId } : {}),
      action: input.action,
      queryDisplay: input.queryDisplay.slice(0, 220),
      rawQuery: Array.isArray(input.rawQuery)
        ? input.rawQuery.slice(0, 25).map((q) => String(q).slice(0, 180))
        : String(input.rawQuery).slice(0, 500),
      ...(input.mode ? { mode: input.mode } : {}),
      ...(typeof input.limit === "number" ? { limit: input.limit } : {}),
      ...(input.isBatch ? { isBatch: true } : {}),
      totalDatabases: input.totalDatabases ?? 0,
      totalResults: input.totalResults ?? 0,
      cacheHits: input.cacheHits ?? 0,
      usedFreeQuota: input.usedFreeQuota ?? 0,
      billedCostUsd: Math.round((input.billedCostUsd ?? 0) * 1_000_000) / 1_000_000,
      upstreamCostUsd: Math.round((input.upstreamCostUsd ?? 0) * 1_000_000) / 1_000_000,
      ipHash,
      userAgentShort,
      hiddenByUser: false,
      responseSnapshot: snapshot,
      createdAt: new Date(),
    };

    await db.collection<UserHistoryDoc>("user_history").insertOne(doc);
  } catch {
    // Non-blocking audit telemetry
  }
}

export async function listUserHistoryForOwner(
  ownerKeyId: string,
  opts?: { includeHidden?: boolean; limit?: number; onlySearches?: boolean }
) {
  if (!hasMongoDb()) return [];
  const db = await getMongoDb();
  if (!db) return [];

  const filter: Record<string, unknown> = { ownerKeyId };
  if (!opts?.includeHidden) {
    filter.hiddenByUser = { $ne: true };
  }
  if (opts?.onlySearches) {
    filter.entryType = "search";
  }

  return db
    .collection<UserHistoryDoc>("user_history")
    .find(filter)
    .sort({ createdAt: -1 })
    .limit(opts?.limit ?? 80)
    .toArray();
}

export async function hideUserHistoryForOwner(ownerKeyId: string): Promise<void> {
  if (!hasMongoDb()) return;
  const db = await getMongoDb();
  if (!db) return;
  await db
    .collection<UserHistoryDoc>("user_history")
    .updateMany({ ownerKeyId }, { $set: { hiddenByUser: true } });
}

export async function upsertUserSavedRecord(input: {
  ownerKeyId: string;
  clientId: string;
  savedId: string;
  database: string;
  query: string;
  savedAt?: string;
  record: Record<string, unknown>;
  note?: string;
}): Promise<void> {
  if (!hasMongoDb()) return;
  const db = await getMongoDb();
  if (!db) return;
  const now = new Date();
  const docId = `${input.ownerKeyId}::${input.savedId}`;
  await db.collection<UserSavedDoc>("user_saved").updateOne(
    { _id: docId },
    {
      $set: {
        ownerKeyId: input.ownerKeyId,
        clientId: input.clientId,
        savedId: input.savedId,
        database: input.database,
        query: input.query,
        savedAt: input.savedAt || now.toISOString(),
        record: input.record,
        note: input.note ?? "",
        hiddenByUser: false,
        updatedAt: now,
      },
      $setOnInsert: {
        createdAt: now,
      },
    },
    { upsert: true }
  );
}

export async function updateUserSavedNote(
  ownerKeyId: string,
  savedId: string,
  note: string
): Promise<void> {
  if (!hasMongoDb()) return;
  const db = await getMongoDb();
  if (!db) return;
  const docId = `${ownerKeyId}::${savedId}`;
  await db
    .collection<UserSavedDoc>("user_saved")
    .updateOne({ _id: docId }, { $set: { note: note.slice(0, 2000), updatedAt: new Date() } });
}

export async function hideUserSavedRecords(ownerKeyId: string, savedId?: string): Promise<void> {
  if (!hasMongoDb()) return;
  const db = await getMongoDb();
  if (!db) return;
  const filter: Record<string, unknown> = savedId
    ? { _id: `${ownerKeyId}::${savedId}` }
    : { ownerKeyId };
  await db
    .collection<UserSavedDoc>("user_saved")
    .updateMany(filter, { $set: { hiddenByUser: true, updatedAt: new Date() } });
}

export async function listUserSavedForOwner(
  ownerKeyId: string,
  opts?: { includeHidden?: boolean; limit?: number }
) {
  if (!hasMongoDb()) return [];
  const db = await getMongoDb();
  if (!db) return [];
  const filter: Record<string, unknown> = { ownerKeyId };
  if (!opts?.includeHidden) {
    filter.hiddenByUser = { $ne: true };
  }
  return db
    .collection<UserSavedDoc>("user_saved")
    .find(filter)
    .sort({ updatedAt: -1 })
    .limit(opts?.limit ?? 200)
    .toArray();
}
