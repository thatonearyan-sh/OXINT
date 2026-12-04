import type { Db } from "mongodb";
import { invalid } from "./api-http.ts";

export interface UsageEvent {
  requestId: string; endpoint: string; action: string; status: number; durationMs: number;
  itemCount: number; totalResults: number; cacheHits: number; cacheItems: number; billedCostUsd: number;
  replayed: boolean;
}
export function usageParams(url: URL, now = Date.now()) {
  const limit = Number(url.searchParams.get("limit") ?? 25);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) invalid("limit must be from 1 to 100.");
  let until = new Date(now);
  let before: { createdAt: Date; _id: string } | null = null;
  const cursor = url.searchParams.get("cursor");
  if (cursor !== null) {
    try {
      if (cursor.length > 250) throw new Error();
      const [end, time, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
      if (!Number.isSafeInteger(end) || end > now || end < now - 30 * 86400000 || !Number.isSafeInteger(time) || time > end || time < end - 30 * 86400000 || !/^req_[a-f\d]{12}$/.test(id)) throw new Error();
      until = new Date(end);
      before = { createdAt: new Date(time), _id: id };
    } catch { invalid("Invalid or expired usage cursor."); }
  }
  return { limit, until, since: new Date(+until - 30 * 86400000), before };
}

export async function usageView(db: Db, apiKeyId: string, url: URL) {
  const { limit, until, since, before } = usageParams(url);
  const col = db.collection<UsageEvent & { _id: string; apiKeyId: string; createdAt: Date; queryDisplay: string }>("user_history");
  const match = { apiKeyId, requestId: { $exists: true }, createdAt: { $gte: since, $lte: until } };
  const page = before ? { $or: [{ createdAt: { $lt: before.createdAt } }, { createdAt: before.createdAt, _id: { $lt: before._id } }] } : {};
  // Inclusion projection is also the public serializer. Legacy history and raw targets never enter this view.
  const [rows, groups] = await Promise.all([
    col.find({ ...match, ...page }).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).project<Omit<UsageEvent, "cacheItems"> & { _id: string; createdAt: Date; queryDisplay: string }>({
      requestId: 1, endpoint: 1, action: 1, status: 1, durationMs: 1, itemCount: 1, totalResults: 1, cacheHits: 1, billedCostUsd: 1, createdAt: 1, queryDisplay: 1, replayed: 1,
    }).toArray(),
    col.aggregate<{ _id: { endpoint: string; action: string }; calls: number; hits: number; items: number; spend: number }>([
      { $match: match }, { $group: { _id: { endpoint: "$endpoint", action: "$action" }, calls: { $sum: 1 }, hits: { $sum: "$cacheHits" }, items: { $sum: "$cacheItems" }, spend: { $sum: "$billedCostUsd" } } },
      { $sort: { calls: -1, "_id.endpoint": 1, "_id.action": 1 } },
    ]).toArray(),
  ]);
  const last = rows[limit - 1];
  const nextCursor = rows.length > limit ? Buffer.from(JSON.stringify([+until, +last.createdAt, last._id])).toString("base64url") : null;
  const totalCalls = groups.reduce((sum,g) => sum + g.calls, 0);
  const totalBilledUsd = Number(groups.reduce((sum,g) => sum + g.spend, 0).toFixed(6));
  const items = groups.reduce((sum,g) => sum + g.items, 0);
  return { ok: true, since, until, records: rows.slice(0,limit).map(({ _id, ...row }) => row), nextCursor, stats: { totalCalls, totalBilledUsd, avgSpendPerCall: totalCalls ? totalBilledUsd / totalCalls : 0,
    cacheHitRate: items ? groups.reduce((sum,g) => sum + g.hits, 0) / items : 0,
    topActions: groups.slice(0,10).map(g => ({ ...g._id, calls: g.calls })) } };
}
