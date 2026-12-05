import { MongoClient, type Db } from "mongodb";

declare global {
  var __oxintMongoPromise: Promise<Db> | undefined;
  var __oxintIndexesDone: boolean | undefined;
}

export function hasMongoDb(): boolean {
  return Boolean((process.env.MONGODB_URI || "").trim());
}

async function ensureIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection("cli_lookup_receipts").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("api_idempotency").createIndex({ apiKeyId: 1, endpoint: 1, keyDigest: 1 }, { unique: true }),
    db.collection("api_idempotency").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("api_idempotency").createIndex({ state: 1, leaseUntil: 1 }),
    db.collection("api_outbox").createIndex({ apiKeyId: 1, createdAt: -1 }),
    db.collection("api_outbox").createIndex({ availableAt: 1 }, { sparse: true }),
    db.collection("api_outbox").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("user_history").createIndex({ apiKeyId: 1, createdAt: -1, _id: -1 }),
  ]);
  await Promise.allSettled([
    db.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("account_recovery").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("free_signup_networks").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("free_signup_emails").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("sessions").createIndex({ keyId: 1, createdAt: 1 }),
    db.collection("access_keys").createIndex({ codeDigest: 1 }, { unique: true }),
    db.collection("access_keys").createIndex({ clientId: 1 }, { unique: true, sparse: true }),
    db.collection("access_keys").createIndex({ email: 1, source: 1 }),
    db.collection("access_keys").createIndex({ createdAt: -1 }),
    db.collection("access_keys").createIndex({ source: 1, createdAt: -1 }),
    db.collection("orders").createIndex({ oxapayTrackId: 1 }),
    db.collection("orders").createIndex({ createdAt: -1 }),
    db.collection("cache_entries").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("rate_limits").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("used_captchas").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("api_keys").createIndex({ keyDigest: 1 }, { unique: true }),
    db.collection("api_keys").createIndex({ ownerKeyId: 1, createdAt: -1 }),
    db.collection("user_history").createIndex({ ownerKeyId: 1, createdAt: -1 }),
    db.collection("user_history").createIndex({ createdAt: -1 }),
    db.collection("user_history").createIndex({ clientId: 1, createdAt: -1 }),
    db.collection("user_saved").createIndex({ ownerKeyId: 1, savedId: 1 }, { unique: true }),
    db.collection("user_saved").createIndex({ ownerKeyId: 1, updatedAt: -1 }),
    db.collection("vouchers").createIndex({ codeDigest: 1 }, { unique: true }),
    db.collection("vouchers").createIndex({ createdAt: -1 }),
  ]);
}

/** Connect cleanly to isolated OXINT database using pooled MongoClient across cold/warm lambdas. */
export async function getMongoDb(): Promise<Db | null> {
  const uri = (process.env.MONGODB_URI || "").trim();
  if (!uri) return null;

  if (!globalThis.__oxintMongoPromise) {
    const dbName = (process.env.MONGODB_DB || "oxint").trim() || "oxint";
    const client = new MongoClient(uri, {
      maxPoolSize: 6,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5_000,
    });
    globalThis.__oxintMongoPromise = client
      .connect()
      .then(async (connected) => {
        const db = connected.db(dbName);
        if (!globalThis.__oxintIndexesDone) {
          await ensureIndexes(db);
          globalThis.__oxintIndexesDone = true;
        }
        return db;
      })
      .catch((err) => {
        void client.close().catch(() => undefined);
        globalThis.__oxintMongoPromise = undefined;
        throw err;
      });
  }

  try {
    return await globalThis.__oxintMongoPromise;
  } catch {
    return null;
  }
}
