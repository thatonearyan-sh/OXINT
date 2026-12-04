import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { hasUpstashRedis, runRedisCommand } from "./cache.ts";
import { getMongoDb, hasMongoDb } from "./mongo.ts";

export const SESSION_COOKIE_NAME = "osint_session";
export const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 days
const MAX_RATE_BUCKETS = 1000;

export type SessionRole = "root" | "std" | "key";

export interface SignedSessionPayload {
  sid: string;
  kid: string;
  r: SessionRole;
  exp: number;
}

interface RateBucket {
  timestamps: number[];
}

declare global {
  var __osintRateLimits: Map<string, RateBucket> | undefined;
  var __osintRuntimeSecret: string | undefined;
}

function getRateMap(): Map<string, RateBucket> {
  if (!globalThis.__osintRateLimits) {
    globalThis.__osintRateLimits = new Map<string, RateBucket>();
  }
  return globalThis.__osintRateLimits;
}

export function getSigningSecret(): string {
  const explicit = (process.env.SESSION_SECRET || "").trim();
  if (explicit) return explicit;
  const fallbackPass = (
    process.env.LEAKOSINT_API_TOKEN ||
    process.env.ADMIN_PASSCODE ||
    process.env.ACCESS_PASSCODE ||
    ""
  ).trim();
  if (fallbackPass) {
    return crypto.createHash("sha256").update(`oxint-session:${fallbackPass}`).digest("hex");
  }
  if (!globalThis.__osintRuntimeSecret) {
    globalThis.__osintRuntimeSecret = crypto.randomBytes(32).toString("hex");
  }
  return globalThis.__osintRuntimeSecret;
}

function timingSafeCompare(candidate: string, expected: string): boolean {
  if (!expected) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isPasscodeRequired(): boolean {
  return Boolean(
    (process.env.ACCESS_PASSCODE || "").trim() ||
      (process.env.ADMIN_PASSCODE || "").trim() ||
      hasMongoDb()
  );
}

export function verifyPasscode(candidate: string): boolean {
  const expected = (process.env.ACCESS_PASSCODE || "").trim();
  if (!expected) return false;
  return timingSafeCompare(candidate, expected);
}

export function verifyControlPasscode(candidate: string): boolean {
  const expected = (process.env.ADMIN_PASSCODE || "").trim();
  if (!expected) return false;
  return timingSafeCompare(candidate, expected);
}

export function digestAccessPasscode(raw: string): string {
  const salt = (process.env.KEY_DIGEST_SALT || process.env.SESSION_SECRET || "oxint-key-salt-v1").trim();
  return crypto.createHmac("sha256", salt).update(`passcode:${raw.trim()}`).digest("hex");
}

export function createSignedSessionToken(params: { sid: string; kid: string; r: SessionRole }): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const payloadObj: SignedSessionPayload = { sid: params.sid, kid: params.kid, r: params.r, exp };
  const payload = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySignedSessionToken(token?: string | null): SignedSessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", getSigningSecret()).update(payloadB64).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as SignedSessionPayload;
    if (
      !parsed ||
      typeof parsed.sid !== "string" ||
      typeof parsed.kid !== "string" ||
      !["root", "std", "key"].includes(parsed.r) ||
      typeof parsed.exp !== "number" ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifySessionToken(token?: string | null): boolean {
  return verifySignedSessionToken(token) !== null;
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "local";
}

/**
 * Shared atomic bucketed rate limiter across Upstash Redis, MongoDB TTL, and memory LRU.
 */
export async function incrementRateBucket(
  compositeKey: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSec: number; remaining: number }> {
  if (hasUpstashRedis()) {
    const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
    const slot = Math.floor(Date.now() / windowMs);
    const redisKey = `rl:${compositeKey}:${slot}`;
    const count = await runRedisCommand<number>(["INCR", redisKey]);
    if (typeof count === "number") {
      if (count === 1) {
        void runRedisCommand(["EXPIRE", redisKey, windowSec]);
      }
      if (count > maxRequests) {
        const elapsedSec = Math.floor((Date.now() % windowMs) / 1000);
        return { allowed: false, retryAfterSec: Math.max(1, windowSec - elapsedSec), remaining: 0 };
      }
      return {
        allowed: true,
        retryAfterSec: 0,
        remaining: Math.max(0, maxRequests - count),
      };
    }
  }

  if (hasMongoDb()) {
    const db = await getMongoDb();
    if (db) {
      try {
        const slot = Math.floor(Date.now() / windowMs);
        const docId = `rl:${compositeKey}:${slot}`;
        const expiresAt = new Date((slot + 1) * windowMs + 5_000);
        const col = db.collection<{ _id: string; count: number; expiresAt: Date }>("rate_limits");
        let result: { count?: number } | null = null;
        try {
          result = await col.findOneAndUpdate(
            { _id: docId },
            { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
            { upsert: true, returnDocument: "after" }
          );
        } catch (err: unknown) {
          const code = typeof err === "object" && err && "code" in err ? (err as { code?: number }).code : undefined;
          if (code === 11000) {
            result = await col.findOneAndUpdate(
              { _id: docId },
              { $inc: { count: 1 } },
              { returnDocument: "after" }
            );
          } else {
            throw err;
          }
        }
        const count = result?.count ?? 1;
        if (count > maxRequests) {
          const retryAfterSec = Math.max(1, Math.ceil(((slot + 1) * windowMs - Date.now()) / 1000));
          return { allowed: false, retryAfterSec, remaining: 0 };
        }
        return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, maxRequests - count) };
      } catch {
        // Fall through cleanly to local LRU limiter
      }
    }
  }

  const map = getRateMap();
  if (!map.has(compositeKey) && map.size >= MAX_RATE_BUCKETS) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  const now = Date.now();
  const entry = map.get(compositeKey) || { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((ts) => now - ts < windowMs);

  if (entry.timestamps.length >= maxRequests) {
    const oldest = entry.timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    map.set(compositeKey, entry);
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  entry.timestamps.push(now);
  map.delete(compositeKey);
  map.set(compositeKey, entry);
  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: Math.max(0, maxRequests - entry.timestamps.length),
  };
}

export async function readRateBucket(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const id = `rl:${key}:${Math.floor(now / windowMs)}`;
  let count: number | null = null;
  if (hasUpstashRedis()) {
    const value = await runRedisCommand<string>(["GET", id]);
    if (value !== null) count = Number(value);
  }
  if (count === null && hasMongoDb()) {
    const db = await getMongoDb();
    const row = await db?.collection<{ _id: string; count: number }>("rate_limits").findOne({ _id: id });
    count = row?.count ?? null;
  }
  count ??= globalThis.__osintRateLimits?.get(key)?.timestamps.filter(ts => now - ts < windowMs).length ?? 0;
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, limit - count) };
}

/**
 * Enforce sliding/fixed-window rate limits per IP + bucket.
 */
export async function checkRateLimit(
  req: NextRequest,
  opts?: { bucket?: string; maxRequests?: number; windowMs?: number }
): Promise<{ allowed: boolean; retryAfterSec: number; remaining: number }> {
  const bucketName = opts?.bucket || "search";
  const maxRequests = opts?.maxRequests ?? 30;
  const windowMs = opts?.windowMs ?? 60_000;
  const ip = getClientIp(req);
  return incrementRateBucket(`${bucketName}:${ip}`, maxRequests, windowMs);
}
