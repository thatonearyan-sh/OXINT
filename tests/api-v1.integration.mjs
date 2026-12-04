/* Run against a disposable loopback replica set after npm run build. No paid services are used. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { checkMobile } from "./api-mobile.mjs";
import { mintApiKey, updateApiKeyRecord } from "../src/lib/api-keys.ts";
import { createSignedSessionToken } from "../src/lib/auth.ts";
import { ALL_OFFER_IDS } from "../src/lib/offers.ts";
import { bill, recoverAbandoned } from "../src/lib/api-billing.ts";
import { dispatchWebhook, latestDelivery } from "../src/lib/api-webhooks.ts";
import { getMongoDb } from "../src/lib/mongo.ts";
import { makeCacheKey } from "../src/lib/cache.ts";
import { runEnrich, enrichInput } from "../src/lib/api-input.ts";
import { usageView } from "../src/lib/api-usage.ts";

const require = createRequire(import.meta.url);
const uri = process.env.OXINT_TEST_MONGO_URI;
if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/(?:\?replicaSet=[a-z0-9_-]+)?$/i.test(uri ?? "")) throw new Error("Set OXINT_TEST_MONGO_URI to an isolated local replica set.");
const port = 47180;
const base = "http://127.0.0.1:" + port;
const dbName = "oxint_qa_" + randomUUID().replaceAll("-","");
for (const f of [".env", ".env.local", ".env.production", ".env.production.local"]) {
  if (existsSync(f)) for (const m of readFileSync(f,"utf8").matchAll(/^([A-Za-z_][A-Za-z0-9_]*)=/gm)) process.env[m[1]] = "";
}
Object.assign(process.env, { MONGODB_DB: dbName, MONGODB_URI: uri, SESSION_SECRET: randomUUID(), KEY_DIGEST_SALT: randomUUID(), LEAKOSINT_API_TOKEN: "fixture-cache-only", CRON_SECRET: randomUUID(),
  UPSTASH_REDIS_REST_URL: "", KV_REST_API_URL: "", RESEND_API_KEY: "", NEXT_TELEMETRY_DISABLED: "1" });
let db, server;
before(async () => {
  db = await getMongoDb(); assert.ok(db);
  server = spawn(process.execPath,[require.resolve("next/dist/bin/next"), "start","-H","127.0.0.1","-p",String(port)], { stdio:"ignore", env:process.env });
  for (let i=0; i<80; i++) {
    if (server.exitCode !== null) throw new Error("Test server failed to start.");
    if ((await fetch(base+"/api/v1/openapi.json").catch(() => null))?.ok) return;
    await delay(200);
  }
  throw new Error("Test server did not become ready.");
});
after(async () => {
  if (server && server.exitCode === null) { const closed=once(server,"exit"); server.kill(); await closed; }
  if (db) { await db.dropDatabase(); await db.client.close(); }
});
async function fixture(balance=1) {
  const owner = "qa_" + randomUUID(), sid = randomUUID();
  await db.collection("access_keys").insertOne({ _id:owner, clientId:owner, label:"Test account", codeDigest:owner, active:true, allowedOffers:ALL_OFFER_IDS, creditsUsd:balance, createdAt:new Date() });
  await db.collection("sessions").insertOne({ _id:sid, keyId:owner, role:"key", expiresAt:new Date(Date.now()+3600000) });
  const minted = await mintApiKey({ ownerKeyId:owner, clientId:owner, name:"Integration key", keyType:"metered", allowedOffers:ALL_OFFER_IDS });
  return { owner, cookie:"osint_session="+createSignedSessionToken({ sid,kid:owner,r:"key" }), id:minted.apiKey.id, secret:minted.secret };
}
async function call(path,k,body,headers={},method=body?"POST":"GET") {
  const res = await fetch(base+path, { method, headers: { ...(k ? { Authorization:"Bearer "+k.secret } : {}), ...(body ? { "Content-Type":"application/json" } : {}), ...headers }, ...(body ? { body:JSON.stringify(body) } : {}) });
  const data = res.status === 204 ? null : await res.json();
  if (path.startsWith("/api/v1/")) {
    const id = res.headers.get("x-request-id"); assert.match(id,/^req_[a-f0-9]{12}$/);
    if (data) assert.equal(data.requestId ?? data["x-requestId"],id);
    assert.match(res.headers.get("cache-control"),/no-store/);
  }
  return { res,data };
}
const wallet = async k => (await db.collection("access_keys").findOne({ _id:k.owner })).creditsUsd;
async function inputFor(k, header, execute) {
  return { db, key:await db.collection("api_keys").findOne({_id:k.id}), balance:await wallet(k), header, endpoint:"tools", action:"address", requestId:randomUUID(),
    payload:{action:"address",count:1}, maxUsd:.002, execute };
}
const tool = {action:"address",count:1};

test("HTTP preflight, versioned metadata, unauthorized, invalid method and unknown routes", async () => {
  for (const [path,method] of Object.entries({account:"GET",estimate:"POST",tools:"POST",search:"POST",enrich:"POST",usage:"GET",health:"GET","openapi.json":"GET"})) {
    const {res} = await call("/api/v1/"+path,null,null,{ Origin:"https://example.org", "Access-Control-Request-Method":method },"OPTIONS");
    assert.equal(res.status,204); assert.match(res.headers.get("access-control-allow-methods"),new RegExp(method));
  }
  assert.equal((await call("/api/v1/account")).res.status,401);
  assert.equal((await call("/api/v1/absent")).res.status,404);
  assert.equal((await call("/api/v1/tools")).res.status,405);
  assert.equal((await call("/api/v1/openapi.json")).data.openapi,"3.1.0");
  assert.equal((await call("/api/jobs/api-maintenance")).res.status,401);
  assert.equal((await call("/api/jobs/api-maintenance",null,null,{Authorization:"Bearer "+process.env.CRON_SECRET})).res.status,200);
});

test("HTTP tools validates before charge, rejects conflicting payloads and replays with fresh identity", async () => {
  const k = await fixture();
  const opts = { "Idempotency-Key":randomUUID() };
  const bad = await call("/api/v1/tools",k,{action:"pan",pan:[]});
  assert.equal(bad.res.status,400); assert.equal(await wallet(k),1);
  const first = await call("/api/v1/tools",k,tool,opts);
  const replay = await call("/api/v1/tools",k,tool,opts);
  assert.equal(first.res.status,200); assert.equal(replay.res.headers.get("x-idempotent-replay"),"true");
  assert.deepEqual(first.data.results,replay.data.results); assert.notEqual(first.data.requestId,replay.data.requestId);
  assert.equal(await wallet(k),.998);
  const health = await call("/api/v1/health",k);
  assert.equal(health.data.remaining.day,4497); assert.equal((await call("/api/v1/health",k)).data.remaining.day,4497);
  await delay(1100);
  assert.equal((await call("/api/v1/tools",k,{...tool,count:2},opts)).data.code,"IDEMPOTENCY_CONFLICT");
});

test("HTTP estimate agrees with cached search, legacy response fields, unlimited pricing and account", async () => {
  const k = await fixture(), query = "sample@example.org";
  const cached = { query, effectiveQuery:query, totalDatabases:0, totalResults:0, databases:[], empty:true, cached:false, upstreamPriceUsd:0, billedCostUsd:0, searchTimeSec:0 };
  await db.collection("cache_entries").insertOne({ _id:makeCacheKey(query,100,"en"), expiresAt:new Date(Date.now()+60000), payload:JSON.stringify(cached) });
  const estimate = (await call("/api/v1/estimate",k,{query})).data;
  assert.equal(estimate.wouldSucceedWithBalance,true); assert.equal(estimate.estimatedCostUsd,.013333);
  const found = (await call("/api/v1/search",k,{query})).data;
  assert.equal(found.cacheHits,1); assert.equal(found.billing.chargedUsd,estimate.estimatedCostUsd); assert.equal(found.keyMode,"personal");
  assert.ok(!("upstreamPriceUsd" in found.results[0]));
  assert.equal((await call("/api/v1/account",k)).data.account.creditsUsd,1-estimate.estimatedCostUsd);
  await db.collection("api_keys").updateOne({_id:k.id},{ $set:{monthlySpendLimitUsd:.013333} });
  assert.equal((await call("/api/v1/estimate",k,{query})).data.wouldSucceedWithBalance,false);
  await db.collection("api_keys").updateOne({_id:k.id},{ $set:{keyType:"unlimited"} });
  assert.equal((await call("/api/v1/estimate",k,{query})).data.estimatedCostUsd,0);
  assert.equal((await call("/api/v1/search",k,{query})).data.billing.chargedUsd,0);
});

test("HTTP session key policies enforce isolation, restricted origin, owner scopes and expiry", async () => {
  const k=await fixture(), other=await fixture();
  const patch = (cookie,id,updates) => call("/api/keys", null,{apiKeyId:id,...updates},{cookie},"PATCH");
  assert.equal((await patch(other.cookie,k.id,{ active:false })).res.status,404);
  const setup = await patch(k.cookie,k.id,{ allowedOrigins:["https://example.org"], allowedIps:["127.0.0.0/8"], monthlySpendLimitUsd:.003, webhookUrl:"https://8.8.8.8/events" });
  assert.ok(setup.data.webhookSigningSecret); assert.equal(setup.data.apiKey.monthlySpendLimitUsd,.003);
  const rotated = await patch(k.cookie,k.id,{ rotateWebhookSecret:true });
  assert.notEqual(rotated.data.webhookSigningSecret,setup.data.webhookSigningSecret);
  const list = await call("/api/keys",null,null,{cookie:k.cookie});
  assert.ok(!JSON.stringify(list.data).includes("webhookSecret")); assert.ok(!JSON.stringify(list.data).includes(rotated.data.webhookSigningSecret));
  assert.equal((await call("/api/v1/account",k)).res.status,403);
  const headers = {Origin:"https://example.org","x-forwarded-for":"127.0.0.1"};
  assert.equal((await call("/api/v1/account",k,null,headers)).res.status,200);
  await db.collection("access_keys").updateOne({_id:k.owner},{$set:{allowedOffers:["email"]}});
  assert.equal((await call("/api/v1/tools",k,tool,headers)).data.code,"FORBIDDEN_ACCOUNT_SCOPE");
  assert.deepEqual((await call("/api/v1/estimate",k,{query:"sample@example.org"},headers)).data.missingOwnerScopes,[]);
  assert.equal((await patch(k.cookie,k.id,{allowedOffers:["vehicle"]})).res.status,403);
  await db.collection("api_keys").updateOne({_id:k.id},{$set:{expiresAt:new Date(0)}});
  assert.equal((await call("/api/v1/health",k,null,headers)).data.code,"API_KEY_EXPIRED");
});

test("database contention serializes claims, cap and wallet, with a single replay receipt", async () => {
  const k=await fixture(.004);
  await updateApiKeyRecord({ apiKeyId:k.id, policy:{ monthlySpendLimitUsd:.002 } });
  let started,release;
  const gate = new Promise(resolve => { release=resolve; });
  const entered = new Promise(resolve => { started=resolve; });
  let executed=0;
  const input=await inputFor(k,"concurrent",async () => { executed++; started(); await gate; return {body:{ok:true},retailUsd:.002}; });
  const run=bill(input);
  await entered;
  try {
    await assert.rejects(bill({...input,requestId:randomUUID()}),{ code:"IDEMPOTENCY_IN_PROGRESS" });
    const attempts=await Promise.allSettled(Array.from({length:5},()=>bill({...input,header:randomUUID(),requestId:randomUUID()})));
    assert.ok(attempts.every(a=>a.status==="rejected" && a.reason.code==="MONTHLY_SPEND_LIMIT"));
  } finally { release(); }
  assert.equal((await run).charged,.002); assert.equal((await bill(input)).charged,0); assert.equal(executed,1);
  assert.equal(await wallet(k),.002);
  const doc=await db.collection("api_keys").findOne({_id:k.id});
  assert.equal(doc.spendMicros,2000); assert.equal(doc.totalRequests,1);
  await db.collection("api_idempotency").updateOne({apiKeyId:k.id},{$set:{expiresAt:new Date(0)}});
  await updateApiKeyRecord({apiKeyId:k.id,policy:{monthlySpendLimitUsd:null}});
  const next=await Promise.allSettled(Array.from({length:4},(_,i)=>bill({...input,header:i===0?"concurrent":randomUUID(),requestId:randomUUID()})));
  assert.equal(next.filter(a=>a.status==="fulfilled").length,1); assert.equal(await wallet(k),0); assert.equal(executed,2);
});

test("refunded outcomes and abandoned leases stay terminal, including a late worker", async () => {
  const k=await fixture(.01);
  const input=await inputFor(k,"abandoned",async () => ({body:{ok:true},retailUsd:.002}));
  let entered,release;
  const started=new Promise(r=>{entered=r;});
  const wait=new Promise(r=>{release=r;});
  const late=bill({...input,execute:async()=>{entered();await wait;return {body:{ok:true},retailUsd:.002};}});
  await started;
  try {
    await db.collection("api_idempotency").updateOne({apiKeyId:k.id},{$set:{leaseUntil:new Date(0)}});
    await Promise.all([recoverAbandoned(db),recoverAbandoned(db)]);
  } finally { release(); }
  assert.equal((await late).status,503); assert.equal((await bill(input)).status,503);
  const failed=await bill({...input,header:"failure",execute:async()=>{throw new Error("sensitive");}});
  assert.equal(failed.status,500); assert.ok(!JSON.stringify(failed).includes("sensitive"));
  assert.equal((await bill({...input,header:"failure"})).status,500);
  assert.equal(await wallet(k),.01); assert.equal((await db.collection("api_keys").findOne({_id:k.id})).spendMicros,0);
});

test("batch settlement refunds the failed portion and durably queues one event per operation", async () => {
  const k=await fixture(.02);
  await updateApiKeyRecord({apiKeyId:k.id,webhookUrl:"https://8.8.8.8/events"});
  const batch=enrichInput({items:[{type:"domain",value:"example.org"},{type:"domain",value:"example.org"},{type:"pincode",value:"110001"}]});
  const input={...await inputFor(k,"partial",()=>runEnrich(batch,async type=>type==="domain"?{ok:true,cached:true,result:{}}:{ok:false,status:404,error:"private"})),endpoint:"enrich",action:"batch",maxUsd:.01,payload:batch};
  assert.equal((await bill(input)).charged,.005); assert.equal((await bill(input)).charged,0); assert.equal(await wallet(k),.015);
  assert.equal(await db.collection("api_outbox").countDocuments({apiKeyId:k.id}),1);
  const ids=[];
  await dispatchWebhook(db,async (_url,_secret,event)=>{ids.push(event._id);return false;});
  assert.equal((await latestDelivery(db,k.id)).state,"retrying");
  await db.collection("api_outbox").updateOne({apiKeyId:k.id},{$set:{availableAt:new Date(0)}});
  await dispatchWebhook(db,async (_url,_secret,event)=>{ids.push(event._id);return true;});
  assert.equal((await latestDelivery(db,k.id)).state,"delivered"); assert.equal(ids[0],ids[1]);
});

test("HTTP scoped usage includes failures, stable pagination, safe displays and whole-window stats", async () => {
  const k=await fixture(), other=await fixture();
  await call("/api/v1/tools",k,tool); await call("/api/v1/tools",k,{action:"pan",pan:[]});
  await call("/api/v1/account",other);
  const page=await call("/api/v1/usage?limit=1",k);
  assert.equal(page.data.stats.totalCalls,2); assert.equal(page.data.stats.totalBilledUsd,.002);
  assert.equal(page.data.records[0].status,400); assert.ok(page.data.nextCursor);
  const second=await call("/api/v1/usage?limit=1&cursor="+page.data.nextCursor,k);
  assert.equal(second.data.records[0].status,200); assert.equal(second.data.nextCursor,null);
  for (const privateField of ["rawQuery","responseSnapshot","ipHash","userAgentShort","ownerKeyId","apiKeyId"]) assert.ok(!(privateField in second.data.records[0]));
  assert.equal((await call("/api/keys/usage?apiKeyId="+k.id,null,null,{cookie:other.cookie})).res.status,404);
  assert.equal((await call("/api/keys/usage?apiKeyId="+k.id,null,null,{cookie:k.cookie})).res.status,200);
  assert.equal((await usageView(db,other.id,new URL(base))).stats.totalCalls,1);
});

test("HTTP Rate Guard emits safe 429 and read-only health remains accessible", async () => {
  const k=await fixture();
  const slot=Math.floor(Date.now()/86400000);
  await db.collection("rate_limits").insertOne({_id:"rl:ak:"+k.id+":24h:"+slot,count:4500,expiresAt:new Date(Date.now()+86400000)});
  const limited=await call("/api/v1/tools",k,tool);
  assert.equal(limited.res.status,429); assert.equal(limited.data.code,"API_RATE_LIMIT"); assert.ok(Number(limited.res.headers.get("retry-after"))>0);
  assert.equal(limited.res.headers.get("x-ratelimit-remaining-day"),"0");
  assert.equal((await call("/api/v1/health",k)).data.remaining.day,0); assert.equal(await wallet(k),1);
});


if (process.env.OXINT_TEST_CHROMIUM) {
  test("Chromium at 375px executes a live playground request and opens authenticated key settings and usage", { timeout: 45000 }, async () => {
    await checkMobile(process.env.OXINT_TEST_CHROMIUM,base,await fixture());
  });
}
