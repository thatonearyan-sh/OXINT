import crypto from "node:crypto";
import { getMongoDb, hasMongoDb } from "./mongo.ts";
import type { NormalizedQueryResult } from "./types.ts";

interface CacheEntry {
  value: string;
  expiresAt: number;
}

const DEFAULT_TTL_SEC = 60 * 60 * 12; // 12 hours for positive hits
const EMPTY_TTL_SEC = 60 * 15; // 15 minutes for empty results
const MAX_MEMORY_ENTRIES = 600;

declare global {
  var __osintMemoryCache: Map<string, CacheEntry> | undefined;
}

function getMemoryStore(): Map<string, CacheEntry> {
  if (!globalThis.__osintMemoryCache) {
    globalThis.__osintMemoryCache = new Map<string, CacheEntry>();
  }
  return globalThis.__osintMemoryCache;
}

function getRedisCreds(): { url: string; token: string } | null {
  const rawUrl = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").trim();
  const rawToken = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "").trim();
  if (!rawUrl || !rawToken) return null;
  return { url: rawUrl.replace(/\/$/, ""), token: rawToken };
}

export function hasUpstashRedis(): boolean {
  return getRedisCreds() !== null;
}

/** Execute a single Redis command via Upstash REST pipeline API. */
export async function runRedisCommand<T = unknown>(args: (string | number)[]): Promise<T | null> {
  const creds = getRedisCreds();
  if (!creds) return null;
  try {
    const res = await fetch(creds.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      cache: "no-store",
      signal: AbortSignal.timeout(2_500),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { result?: T; error?: string };
    return payload.error ? null : (payload.result ?? null);
  } catch {
    return null;
  }
}

export async function getJsonCache<T>(key: string): Promise<T | null> {
  const store = getMemoryStore();
  const local = store.get(key);
  if (local) {
    if (Date.now() < local.expiresAt) {
      store.delete(key);
      store.set(key, local);
      try {
        return JSON.parse(local.value) as T;
      } catch {
        store.delete(key);
      }
    } else {
      store.delete(key);
    }
  }

  const raw = await runRedisCommand<string | null>(["GET", key]);
  if (raw && typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as T;
      store.set(key, { value: raw, expiresAt: Date.now() + EMPTY_TTL_SEC * 1000 });
      return parsed;
    } catch {
      return null;
    }
  }

  if (hasMongoDb()) {
    const db = await getMongoDb();
    if (db) {
      try {
        const doc = await db.collection<{ _id: string; payload: string; expiresAt: Date }>("cache_entries").findOne({
          _id: key,
          expiresAt: { $gt: new Date() },
        });
        if (doc?.payload) {
          const parsed = JSON.parse(doc.payload) as T;
          store.set(key, { value: doc.payload, expiresAt: doc.expiresAt.getTime() });
          return parsed;
        }
      } catch {
        // Ignore Mongo cache read error cleanly
      }
    }
  }

  return null;
}

export async function setJsonCache<T>(key: string, value: T, ttlSec: number): Promise<void> {
  const serialized = JSON.stringify(value);
  const store = getMemoryStore();
  if (store.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(key, { value: serialized, expiresAt: Date.now() + ttlSec * 1000 });

  await runRedisCommand(["SETEX", key, ttlSec, serialized]);

  if (!hasUpstashRedis() && hasMongoDb()) {
    const db = await getMongoDb();
    if (db) {
      try {
        await db.collection<{ _id: string; payload: string; expiresAt: Date }>("cache_entries").updateOne(
          { _id: key },
          {
            $set: {
              payload: serialized,
              expiresAt: new Date(Date.now() + ttlSec * 1000),
            },
          },
          { upsert: true }
        );
      } catch {
        // Ignore Mongo cache write failure
      }
    }
  }
}

export function makeCacheKey(effectiveQuery: string, limit: number, lang: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${lang}|${limit}|${effectiveQuery}`)
    .digest("hex");
  return `osint:v2:${digest}`;
}

export async function getCachedResult(key: string): Promise<NormalizedQueryResult | null> {
  const hit = await getJsonCache<NormalizedQueryResult>(key);
  if (!hit) return null;
  return { ...hit, cached: true, billedCostUsd: 0 };
}

export async function setCachedResult(
  key: string,
  value: NormalizedQueryResult,
  ttlSec?: number
): Promise<void> {
  const effectiveTtl = ttlSec ?? (value.empty ? EMPTY_TTL_SEC : DEFAULT_TTL_SEC);
  await setJsonCache(key, value, effectiveTtl);
}
