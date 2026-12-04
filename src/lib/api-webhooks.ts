import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request } from "node:https";
import { checkServerIdentity } from "node:tls";
import type { Db } from "mongodb";
import type { ApiKeyDoc } from "./api-keys.ts";
import { invalid } from "./api-http.ts";
import { publicAddress } from "./api-policy.ts";
import { openSecret } from "./sealed-secret.ts";

export async function webhookTarget(raw: unknown, resolve = (host: string) => lookup(host, { all: true, verbatim: true })) {
  if (typeof raw !== "string" || raw.length > 2048 || /[\\\s?#]/.test(raw)) invalid("Provide a public HTTPS webhook URL without credentials, query or fragment.");
  let url: URL;
  try { url = new URL(raw); } catch { return invalid("Invalid webhook URL."); }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (url.protocol !== "https:" || url.username || url.password || (!isIP(host) && !host.includes("."))) invalid("Provide a public HTTPS webhook URL.");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await Promise.race([
      resolve(host),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error()), 2500); }),
    ]);
    if (!addresses.length || addresses.some(a => !publicAddress(a.address) || isIP(a.address) !== a.family)) throw new Error();
    return { url, host, ip: addresses[0].address };
  } catch { return invalid("Webhook must resolve to a public HTTPS destination."); }
  finally { clearTimeout(timer); }
}

export function signWebhook(secret: string, timestamp: string, raw: string | Buffer) {
  return "v1=" + createHmac("sha256", secret).update(timestamp + ".").update(raw).digest("hex");
}

export function verifyWebhook(secret: string, timestamp: string, raw: string | Buffer, signature: string, now = Date.now()) {
  if (!/^\d{10}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300 || !/^v1=[0-9a-f]{64}$/.test(signature)) return false;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(signWebhook(secret, timestamp, raw)));
}

export interface OutboxEvent {
  _id: string;
  apiKeyId: string;
  destinationVersion: string;
  createdAt: Date;
  payload: { endpoint: string; action: string; requestId: string; chargedUsd: number };
  deliveryState?: "queued" | "delivering" | "retrying" | "delivered" | "exhausted" | "cancelled";
  lastAttemptAt?: Date;
  availableAt?: Date;
  expiresAt?: Date;
  attempts: number;
  lease?: string;
}

export async function sendWebhook(rawUrl: string, secret: string, event: OutboxEvent) {
  const { url, host, ip } = await webhookTarget(rawUrl);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const raw = JSON.stringify({ id: event._id, timestamp: event.createdAt.toISOString(), type: "api.request.completed", data: event.payload });
  return new Promise<boolean>((resolve, reject) => {
    // Connect to the validated address directly. TLS identity and HTTP Host use the original hostname.
    const req = request({
      hostname: ip, port: url.port || 443, path: url.pathname, method: "POST", agent: false,
      servername: isIP(host) ? "" : host, checkServerIdentity: (_, cert) => checkServerIdentity(host, cert),
      signal: AbortSignal.timeout(5000), maxHeaderSize: 8192,
      headers: { Host: url.host, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(raw),
        "X-Oxint-Event-Id": event._id, "X-Oxint-Timestamp": timestamp, "X-Oxint-Signature": signWebhook(secret, timestamp, raw) },
    }, res => {
      resolve(deliveryAccepted(res.statusCode ?? 0));
      res.destroy(); // No redirects or response-body buffering.
    });
    req.on("error", reject);
    req.end(raw);
  });
}

export const deliveryAccepted = (status: number) => status >= 200 && status < 300;
export function retryDelivery(attempt: number, now: number) {
  return attempt >= 10 ? null : new Date(now + Math.min(3600, 30 * 2 ** (attempt - 1)) * 1000);
}

export async function dispatchWebhook(db: Db, send = sendWebhook) {
  const col = db.collection<OutboxEvent>("api_outbox");
  const lease = randomUUID();
  const event = await col.findOneAndUpdate({ availableAt: { $lte: new Date() } }, {
    $set: { lease, deliveryState: "delivering", lastAttemptAt: new Date(), availableAt: new Date(Date.now() + 60000) }, $inc: { attempts: 1 },
  }, { sort: { availableAt: 1 }, returnDocument: "after" });
  if (!event) return false;
  const key = await db.collection<ApiKeyDoc>("api_keys").findOne({ _id: event.apiKeyId });
  let retry: Date | null = null;
  let finalState: OutboxEvent["deliveryState"] = event.attempts > 10 ? "exhausted" : "cancelled";
  if (event.attempts <= 10 && key?.active && key.webhookUrl && key.webhookSecret && key.webhookVersion === event.destinationVersion) {
    const secret = openSecret(key.webhookSecret, "webhook:" + key._id);
    const delivered = secret && await send(key.webhookUrl, secret, event).catch(() => false);
    finalState = delivered ? "delivered" : "exhausted";
    if (!delivered) retry = retryDelivery(event.attempts, Date.now());
  }
  await col.updateOne({ _id: event._id, lease }, retry
    ? { $set: { availableAt: retry, deliveryState: "retrying" }, $unset: { lease: "" } }
    : { $set: { expiresAt: new Date(Date.now() + 86400000), deliveryState: finalState }, $unset: { availableAt: "", lease: "" } });
  return true;
}


export async function latestDelivery(db: Db, apiKeyId: string) {
  const row = await db.collection<OutboxEvent>("api_outbox").findOne({ apiKeyId }, {
    sort: { createdAt: -1 }, projection: { _id: 1, attempts: 1, createdAt: 1, deliveryState: 1, availableAt: 1, lastAttemptAt: 1 },
  });
  if (!row) return null;
  return { eventId: row._id, state: row.deliveryState ?? "queued", attempts: row.attempts, createdAt: row.createdAt,
    lastAttemptAt: row.lastAttemptAt ?? null, nextEligibleAt: row.deliveryState === "delivering" ? null : row.availableAt ?? null };
}
