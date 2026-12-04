import { getMongoDb, hasMongoDb } from "./mongo.ts";

export type UpstreamChannel = "app" | "personal";
export type UpstreamChannelPolicy = "auto" | "app" | "personal" | "round_robin";

export interface UpstreamChannelSnapshot {
  channel: UpstreamChannel;
  label: string;
  configured: boolean;
  tokenPreview: string | null;
  lastBalanceUsd: number | null;
  freeRequestsLeft: number | null;
  lastPriceUsd: number | null;
  lastLatencyMs: number | null;
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  lastErrorAt: string | null;
  totalCalls: number;
  totalFailovers: number;
}

interface StoredChannelStats {
  lastBalanceUsd?: number | null;
  freeRequestsLeft?: number | null;
  lastPriceUsd?: number | null;
  lastLatencyMs?: number | null;
  lastSuccessAt?: Date | null;
  lastErrorCode?: string | null;
  lastErrorAt?: Date | null;
  totalCalls?: number;
  totalFailovers?: number;
}

interface UpstreamHealthDoc {
  _id: string;
  app?: StoredChannelStats;
  personal?: StoredChannelStats;
  updatedAt?: Date;
}

declare global {
  var __oxintUpstreamStats: Partial<Record<UpstreamChannel, StoredChannelStats>> | undefined;
}

const mem = () => (globalThis.__oxintUpstreamStats ??= {});

function readToken(channel: UpstreamChannel): string {
  const raw = channel === "app" ? process.env.LEAKOSINT_APP_TOKEN : process.env.LEAKOSINT_API_TOKEN;
  return (raw || "").trim();
}

function maskToken(token: string): string | null {
  if (!token) return null;
  if (token.length <= 10) return "••••" + token.slice(-3);
  return `${token.slice(0, 8)}••••${token.slice(-4)}`;
}

export function normalizeChannelPolicy(raw: unknown): UpstreamChannelPolicy {
  return raw === "app" || raw === "personal" || raw === "round_robin" ? raw : "auto";
}

export async function recordUpstreamTelemetry(input: {
  channel: UpstreamChannel;
  ok: boolean;
  balanceUsd?: number | null;
  freeRequestsLeft?: number | null;
  priceUsd?: number | null;
  latencyMs?: number | null;
  errorCode?: string | null;
  failover?: boolean;
}): Promise<void> {
  const now = new Date();
  const prev = mem()[input.channel] ?? {};
  mem()[input.channel] = {
    ...prev,
    totalCalls: (prev.totalCalls ?? 0) + 1,
    totalFailovers: (prev.totalFailovers ?? 0) + (input.failover ? 1 : 0),
    ...(typeof input.balanceUsd === "number" ? { lastBalanceUsd: input.balanceUsd } : {}),
    ...(typeof input.freeRequestsLeft === "number" ? { freeRequestsLeft: input.freeRequestsLeft } : {}),
    ...(typeof input.priceUsd === "number" ? { lastPriceUsd: input.priceUsd } : {}),
    ...(typeof input.latencyMs === "number" ? { lastLatencyMs: input.latencyMs } : {}),
    ...(input.ok
      ? { lastSuccessAt: now, lastErrorCode: null }
      : { lastErrorCode: input.errorCode || "UPSTREAM_ERROR", lastErrorAt: now }),
  };

  if (!hasMongoDb()) return;
  try {
    const db = await getMongoDb();
    if (!db) return;
    const prefix = input.channel;
    const $set: Record<string, unknown> = { updatedAt: now };
    if (typeof input.balanceUsd === "number") $set[`${prefix}.lastBalanceUsd`] = input.balanceUsd;
    if (typeof input.freeRequestsLeft === "number") $set[`${prefix}.freeRequestsLeft`] = input.freeRequestsLeft;
    if (typeof input.priceUsd === "number") $set[`${prefix}.lastPriceUsd`] = input.priceUsd;
    if (typeof input.latencyMs === "number") $set[`${prefix}.lastLatencyMs`] = input.latencyMs;
    if (input.ok) {
      $set[`${prefix}.lastSuccessAt`] = now;
      $set[`${prefix}.lastErrorCode`] = null;
    } else {
      $set[`${prefix}.lastErrorCode`] = input.errorCode || "UPSTREAM_ERROR";
      $set[`${prefix}.lastErrorAt`] = now;
    }
    const $inc: Record<string, number> = { [`${prefix}.totalCalls`]: 1 };
    if (input.failover) $inc[`${prefix}.totalFailovers`] = 1;
    await db.collection<UpstreamHealthDoc>("system_state").updateOne(
      { _id: "upstream_health" },
      { $set, $inc },
      { upsert: true }
    );
  } catch {
    // Non-blocking telemetry
  }
}

function buildSnapshot(channel: UpstreamChannel, dbStats?: StoredChannelStats): UpstreamChannelSnapshot {
  const token = readToken(channel);
  const local = mem()[channel];
  const merged: StoredChannelStats = { ...local, ...dbStats };
  return {
    channel,
    label: channel === "app" ? "App Key (High-Limit Channel)" : "Primary API Key",
    configured: Boolean(token),
    tokenPreview: maskToken(token),
    lastBalanceUsd: merged.lastBalanceUsd ?? null,
    freeRequestsLeft: merged.freeRequestsLeft ?? null,
    lastPriceUsd: merged.lastPriceUsd ?? null,
    lastLatencyMs: merged.lastLatencyMs ?? null,
    lastSuccessAt: merged.lastSuccessAt ? new Date(merged.lastSuccessAt).toISOString() : null,
    lastErrorCode: merged.lastErrorCode ?? null,
    lastErrorAt: merged.lastErrorAt ? new Date(merged.lastErrorAt).toISOString() : null,
    totalCalls: merged.totalCalls ?? 0,
    totalFailovers: merged.totalFailovers ?? 0,
  };
}

export async function getUpstreamHealthSnapshot(): Promise<UpstreamChannelSnapshot[]> {
  let stored: UpstreamHealthDoc | null = null;
  if (hasMongoDb()) {
    try {
      const db = await getMongoDb();
      stored = (await db?.collection<UpstreamHealthDoc>("system_state").findOne({ _id: "upstream_health" })) ?? null;
    } catch {
      stored = null;
    }
  }
  return [
    buildSnapshot("app", stored?.app),
    buildSnapshot("personal", stored?.personal),
  ];
}
