import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes, createHash, createCipheriv } from "node:crypto";
import { ipAllowed, parsePolicy, parseRateLimits, parseRootKeyRules, originAllowed, normalizedOrigin, publicAddress } from "./api-policy.ts";
import { apiResponse, preflight, publicFailure, requestId, rateHeaders } from "./api-http.ts";
import { effectiveRateWindows, getCurrentRateRemaining, enforceApiKeyRateLimits, resolveKeyRuntimeState, sanitizeApiKeyDoc, sanitizeBuyerApiKey, type ApiKeyDoc } from "./api-keys.ts";
import { operationIdentity, claimState, type Operation, withinCap, withinLifetimeCap } from "./api-billing.ts";
import { searchInput, quoteSearch, toolInput, toolScopes, runTool, enrichInput, runEnrich } from "./api-input.ts";
import { signWebhook, verifyWebhook, webhookTarget, deliveryAccepted, retryDelivery } from "./api-webhooks.ts";
import { openSecret, sealSecret } from "./sealed-secret.ts";
import { decryptOrderPasscode } from "./oxapay.ts";
import { getSigningSecret } from "./auth.ts";
import { usageParams } from "./api-usage.ts";
import { apiServers, deploymentApi, dedicatedApi } from "./api-locations.ts";
import { endpoints } from "./api-catalog.ts";
import { openapi } from "./api-openapi.ts";
import { buildBuyerApiKitHtml } from "./api-docs-kit.ts";
import { buildSandboxSearchResponse, resolveUpstreamCandidates } from "./leakosint.ts";
import type { AccessKeyDoc } from "./access-control.ts";
import { readFileSync } from "node:fs";

test("IP policies validate both families, exact matches and non-byte-aligned CIDRs", () => {
  assert.ok(ipAllowed("local", []));
  assert.ok(ipAllowed("192.0.2.31", ["192.0.2.16/28"]));
  assert.ok(!ipAllowed("192.0.2.32", ["192.0.2.16/28"]));
  assert.ok(ipAllowed("2001:db8::8001", ["2001:0db8::8000/113"]));
  assert.ok(!ipAllowed("2001:db8::7fff", ["2001:db8::8000/113"]));
  assert.ok(ipAllowed("::1", ["0:0:0:0:0:0:0:1"]));
  assert.ok(!ipAllowed("1.2.3.40", ["1.2.3.4"]));
  for (const bad of ["1.2.3", "1.2.3.4/", "1.2.3.4/33", "::/129", "::/1/2", "::%lo0", "::/+1", "256.1.1.1"]) assert.throws(() => parsePolicy({ allowedIps: [bad] }));
});

test("origin restrictions fail closed; Origin takes precedence over Referer", () => {
  const allowed = parsePolicy({ allowedOrigins: ["https://EXAMPLE.org:443/"] }).allowedOrigins;
  assert.deepEqual(allowed, ["https://example.org"]);
  for (const origin of ["null", "https://example.org.evil.org", "https://x@example.org", "https:example.org", "https://example.org/path", "https://example.org/#"]) {
    assert.ok(!originAllowed(new Headers({ origin, referer: "https://example.org/path" }), allowed));
  }
  assert.ok(!originAllowed(new Headers(), allowed));
  assert.ok(originAllowed(new Headers({ referer: "https://example.org/path?a=b" }), allowed));
  assert.ok(originAllowed(new Headers(), []));
  assert.equal(normalizedOrigin("ftp://example.org"), null);
});

test("monthly cap uses UTC month and integer microdollars", () => {
  const key = { monthlySpendLimitUsd: 0.003, spendMonth: "2026-12", spendMicros: 1000 } as ApiKeyDoc;
  assert.ok(withinCap(key, .002, "2026-12"));
  assert.ok(!withinCap(key, .002001, "2026-12"));
  assert.ok(withinCap(key, .003, "2027-01"));
  for (const n of [-1, NaN, "1", 1e8, 1.0000001]) assert.throws(() => parsePolicy({ monthlySpendLimitUsd: n }));
  assert.ok(withinCap({ ...key, monthlySpendLimitUsd: 0 }, 0, "2026-12"));
});

test("canonical identities preserve list order, isolate keys and endpoints and validate headers", () => {
  const make = (payload: unknown, k = "k", route = "tools") => operationIdentity(k, route, "example.retry-1", payload);
  const a = make({ x: 1, y: [2,3] });
  assert.deepEqual(a, make({ y: [2,3], x: 1 }));
  assert.notEqual(a.payloadHash, make({ x: 1, y: [3,2] }).payloadHash);
  assert.notEqual(a._id, make({}, "other")._id);
  assert.notEqual(a._id, make({}, "k", "enrich")._id);
  assert.ok(!JSON.stringify(a).includes("example.retry-1"));
  for (const header of ["", "a b", "x".repeat(129)]) assert.throws(() => operationIdentity("k","tools",header,{}));
  const now = new Date();
  const row = { ...a, state: "running", leaseUntil: new Date(+now + 1000) } as Operation;
  assert.equal(claimState(row,a,now), "running");
  assert.equal(claimState(row,make({}),now), "conflict");
  assert.equal(claimState(row,a,new Date(+now+1000)), "abandoned");
  assert.equal(claimState({ ...row, state: "complete" },a,now), "replay");
  assert.equal(claimState({ ...row, state: "complete", expiresAt: now },make({}),now), "new");
});

test("all analyzer actions dispatch with flat request pricing and correct scopes", () => {
  assert.deepEqual(toolScopes, { pan:"pan_decoder", gstin:"pan_decoder", upi:"bank_post", rc:"vehicle", phone:"phone", address:"address_gen" });
  for (const [action, sample] of Object.entries({ pan:"ABCPD1234E", gstin:"27AABCU9603R1ZM", upi:"sample@upi", rc:"MH01AB1234", phone:"+919876543210" })) {
    const outcome = runTool(toolInput({ action, [action]: [sample, "bad"] }));
    assert.equal(outcome.body.results.length,2); assert.equal(outcome.resultCount,1);
    assert.equal(outcome.retailUsd,.002);
    for (const bad of [[], 12, ["",sample], [null], Array(51).fill(sample)]) assert.throws(() => toolInput({ action, [action]: bad }));
  }
  assert.throws(() => toolInput({ action: "__proto__" }));
  assert.equal(runTool(toolInput({ action:"address", country:"in", city:"mumbai" })).resultCount, 3);
  for (const bad of [{ count:21 },{ count:1.5 },{ country:"XX" },{ state:2 },{ city:"Atlantis" }]) assert.throws(() => toolInput({ action:"address", ...bad }));
});

test("enrichment validates before dispatch, deduplicates normalized values and bills only successes", async () => {
  const input = enrichInput({ items: [{ type:"domain",value:"https://www.Example.org/path" },{ type:"domain",value:"example.org" },{ type:"pincode",value:"110001" }] });
  const seen: string[] = [];
  const out = await runEnrich(input, async (type,val) => {
    seen.push(val);
    if (type === "pincode") throw new Error("private diagnostic");
    return { ok:true, cached:true, result:{ domain:val } };
  });
  assert.deepEqual(seen, ["example.org","110001"]);
  assert.equal(out.retailUsd,.005); assert.equal(out.cacheHits,1); assert.equal(out.resultCount,1);
  assert.ok(!JSON.stringify(out).includes("private diagnostic"));
  for (const bad of [{ items: [] },{ items:Array(11).fill({type:"domain",value:"example.org"}) },{ items:[{type:"ip",value:"127.0.0.1"}] },{ type:"ip",value:":::" }]) assert.throws(() => enrichInput(bad));
  await assert.rejects(runEnrich(enrichInput({ type:"domain",value:"example.org" }), async () => { throw new Error("upstream"); }), { code:"LOOKUP_FAILED" });
});

test("estimate uses normalized search input, retail rounding, correct scopes and ceiling", () => {
  const input = searchInput({ query:[" x@example.org ","x@example.org","+919876543210"], limit:12 });
  const q = quoteSearch(input);
  assert.equal(input.query.length,2); assert.equal(input.limit,100); assert.deepEqual(q.required.sort(),["batch","email","phone"]);
  assert.equal(q.retail,Math.round(q.breakdown.reduce((n,x) => n+x.retailCostUsd,0)*1e6)/1e6);
  assert.throws(() => searchInput({ query:Array(26).fill("x") }));
});

test("read-only rate windows and header names track active counters without advancing them", async t => {
  for (const name of ["MONGODB_URI", "UPSTASH_REDIS_REST_URL", "KV_REST_API_URL"]) {
    const previous = process.env[name];
    delete process.env[name];
    t.after(() => { if (previous !== undefined) process.env[name] = previous; });
  }
  const key = "unit-" + requestId();
  const before = await getCurrentRateRemaining(key);
  assert.equal(before.remainingHour,600);
  await enforceApiKeyRateLimits(key);
  const after = await getCurrentRateRemaining(key);
  assert.deepEqual(Object.keys(after.headers).sort(), [...rateHeaders].sort());
  assert.equal(after.headers["X-RateLimit-Limit-Day"],"4500");
  assert.equal(after.remainingDay,4499);
  assert.equal((await getCurrentRateRemaining(key)).remainingDay,4499);
});

test("public signing URL rejects reserved addresses, mixed DNS answers, fragments and credentials", async () => {
  for (const addr of ["0.0.0.0","127.0.0.1","192.168.1.8","100.64.0.1","198.51.100.1","169.254.169.254","224.0.0.1","255.255.255.255","::1","fc00::1","fe90::2","ff02::1","::ffff:7f00:1","2001:db8::1","2002:7f00::1","64:ff9b::1"]) assert.equal(publicAddress(addr),false,addr);
  assert.ok(publicAddress("2606:4700:4700::1111"));
  const resolve = async () => [{ address:"8.8.8.8", family:4 }];
  assert.equal((await webhookTarget("https://example.org/events",resolve)).ip,"8.8.8.8");
  for (const url of ["http://example.org", "https://u:p@example.org", "https://127.1", "https://[::1]", "https://example.org/events?token=1", "https://example.org/#x"]) await assert.rejects(webhookTarget(url,resolve));
  for (const answers of [[], [{address:"8.8.8.8",family:6}], [...await resolve(),{address:"10.0.0.1",family:4}]]) await assert.rejects(webhookTarget("https://example.org", async () => answers));
  await assert.rejects(webhookTarget("https://example.org", async () => { throw new Error(); }));
});

test("webhook verifies exact bytes and timestamp, redirects fail and delivery retries stop", () => {
  const ts = "1800000000", now = Number(ts)*1000, body = Buffer.from('{ "ok": true }');
  const sig = signWebhook("secret",ts,body);
  assert.ok(verifyWebhook("secret",ts,body,sig,now));
  assert.ok(!verifyWebhook("secret",ts,'{"ok":true}',sig,now));
  for (const delta of [-301000,301000]) assert.ok(!verifyWebhook("secret",ts,body,sig,now+delta));
  assert.ok(!verifyWebhook("secret","",body,sig,now));
  for (const status of [199,301,302,307,308,500]) assert.ok(!deliveryAccepted(status));
  assert.ok(deliveryAccepted(204)); assert.equal(+retryDelivery(1,0)!,30000); assert.equal(retryDelivery(10,0),null);
});

test("secret encryption authenticates context, rejects tampering and decrypts legacy order format", () => {
  const sealed = sealSecret("only-once","webhook:one");
  assert.equal(openSecret(sealed,"webhook:one"),"only-once");
  assert.equal(openSecret(sealed,"webhook:other"),null);
  const parts = sealed.split("."); parts[1] = Buffer.alloc(16).toString("base64url");
  assert.equal(openSecret(parts.join("."),"webhook:one"),null);
  const iv = randomBytes(12), key = createHash("sha256").update("oxint-order-aes:" + getSigningSecret()).digest();
  const cipher = createCipheriv("aes-256-gcm",key,iv);
  const bytes = Buffer.concat([cipher.update("legacy"),cipher.final()]);
  assert.equal(decryptOrderPasscode([iv,cipher.getAuthTag(),bytes].map(v=>v.toString("base64url")).join(".")), "legacy");
  const safe = sanitizeApiKeyDoc({ createdAt:new Date(), allowedOffers:[], webhookSecret:"private", keyDigest:"private" } as unknown as ApiKeyDoc);
  assert.ok(!JSON.stringify(safe).includes("private"));
});

test("usage limits and cursor validation reject malformed dates, IDs and unbounded pages", () => {
  for (const query of ["limit=101","limit=-1","limit=NaN","cursor=abcd","cursor="]) assert.throws(() => usageParams(new URL("http://local/?"+query)));
  const now = Date.now();
  const cursor = Buffer.from(JSON.stringify([now,now-100,"req_123456789abc"])).toString("base64url");
  assert.equal(usageParams(new URL("http://local/?cursor="+cursor),now).before?._id, "req_123456789abc");
});

test("OpenAPI matches actual route modules and all schema references resolve", () => {
  assert.equal(openapi.openapi,"3.1.0");
  assert.deepEqual(Object.keys(openapi.paths).sort(), ["/account","/enrich","/estimate","/health","/openapi.json","/search","/tools","/usage"]);
  assert.ok(openapi.servers.some(s => s.url === deploymentApi && s.description === "Active Vercel deployment fallback"));
  for (const [key,info] of Object.entries(endpoints)) {
    const path = openapi.paths["/"+key];
    assert.ok(path[info.method.toLowerCase()]);
    assert.ok(path.options); assert.ok("200" in path[info.method.toLowerCase()].responses);
    const route = readFileSync(new URL("../app/api/v1/"+key+"/route.ts",import.meta.url),"utf8");
    assert.match(route,new RegExp("export (const|function) "+info.method)); assert.match(route,/export const OPTIONS/);
  }
  for (const [,name] of JSON.stringify(openapi).matchAll(/"#\/components\/schemas\/(\w+)"/g)) assert.ok(Object.hasOwn(openapi.components.schemas,name));
});

test("CORS and current identity apply to all business statuses; preflight is bodyless", async () => {
  const ids = new Set();
  for (const status of [200,400,401,402,403,409,429,500]) {
    const id = requestId(), r = apiResponse(id,{ ok:status === 200, requestId:"old" }, status);
    assert.match(id,/^req_[a-f0-9]{12}$/); ids.add(id); assert.equal((await r.json()).requestId,id); assert.equal(r.headers.get("X-Request-Id"),id);
    assert.equal(r.headers.get("Access-Control-Allow-Origin"),"*"); assert.equal(r.headers.get("Access-Control-Allow-Credentials"),null);
    assert.equal(r.headers.get("Vary"),"Origin"); assert.match(r.headers.get("Cache-Control")!,/no-store/);
  }
  assert.equal(ids.size,8); const pre = preflight("POST")();
  assert.equal(pre.status,204); assert.equal(await pre.text(),""); assert.match(pre.headers.get("Access-Control-Allow-Headers")!,/Idempotency-Key/);
  assert.ok(!JSON.stringify(publicFailure(new Error("sensitive diagnostic"))).includes("diagnostic"));
});


test("playground chooses the active deployment and rejects arbitrary destination overrides", () => {
  for (const origin of ["http://localhost:3000","http://127.0.0.1:3000","https://oxint.vercel.app","https://oxint-preview.vercel.app"]) {
    assert.equal(apiServers(origin).preferred, origin + "/api/v1");
    assert.equal(apiServers(origin,"https://evil.example").preferred, origin + "/api/v1");
    assert.equal(apiServers(origin,dedicatedApi).preferred,dedicatedApi);
  }
  assert.equal(apiServers("https://oxint.in").preferred,dedicatedApi);
  assert.equal(apiServers("https://oxint.vercel.app.evil.org").preferred,deploymentApi);
  assert.equal(apiServers("https://example.org", "https://example.org/api/v1").preferred,deploymentApi);
});

test("composable root rules and custom rate limits validate strictly", () => {
  const valid = parseRootKeyRules({
    walletMode: "standalone",
    creditBalanceUsd: 12.5,
    lifetimeSpendLimitUsd: 50,
    dailyRequestLimit: 500,
    maxTotalRequests: 2500,
    maxQueryLimit: 1000,
    maxBatchSize: 10,
    priceMultiplier: 0.8,
    allowCacheBypass: false,
    sandboxMode: true,
    upstreamChannel: "round_robin",
    customRateLimits: { perSecond: 5, perDay: 1000 },
    status: "paused",
    statusReason: "Manual review",
    slidingDurationDays: 14,
  });
  assert.equal(valid.walletMode, "standalone");
  assert.equal(valid.creditBalanceUsd, 12.5);
  assert.equal(valid.priceMultiplier, 0.8);
  assert.equal(valid.allowCacheBypass, false);
  assert.deepEqual(valid.customRateLimits, { perSecond: 5, perDay: 1000 });
  assert.deepEqual(effectiveRateWindows({ customRateLimits: valid.customRateLimits, dailyRequestLimit: 400 }), {
    perSecond: 5, perMinute: 120, perHour: 600, perDay: 400,
  });
  for (const bad of [{ walletMode: "bad" }, { creditBalanceUsd: -1 }, { priceMultiplier: 10 }, { maxQueryLimit: 50 }, { maxBatchSize: 30 }, { status: "unknown" }, { upstreamChannel: "bad" }]) {
    assert.throws(() => parseRootKeyRules(bad));
  }
  assert.throws(() => parseRateLimits({ perSecond: 99 }));
  assert.ok(withinLifetimeCap({ lifetimeSpendLimitUsd: 1, totalSpentUsd: 0.99 }, 0.01));
  assert.ok(!withinLifetimeCap({ lifetimeSpendLimitUsd: 1, totalSpentUsd: 0.99 }, 0.02));
});

test("key runtime state machine differentiates paused, suspended, revoked, scheduled, expired, depleted, spend limits and quotas", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const baseKey: ApiKeyDoc = {
    _id: "ak_1", ownerKeyId: "standalone", clientId: "KEY", name: "Buyer Key",
    keyDigest: "secret-hash", keyPreview: "ox_live_1234••••abcd", keyType: "metered",
    walletMode: "standalone", creditBalanceUsd: 5, allowedOffers: ["email", "pan_decoder"],
    active: true, status: "active", totalRequests: 10, totalSpentUsd: 1, createdAt: now,
  };
  assert.equal(resolveKeyRuntimeState(baseKey, null, now).status, "active");
  assert.equal(resolveKeyRuntimeState({ ...baseKey, status: "paused", active: false, statusReason: "Maintenance" }, null, now).errorCode, "KEY_PAUSED");
  assert.equal(resolveKeyRuntimeState({ ...baseKey, status: "suspended" }, null, now).errorCode, "KEY_SUSPENDED");
  assert.equal(resolveKeyRuntimeState({ ...baseKey, status: "revoked" }, null, now).errorCode, "KEY_REVOKED");
  assert.equal(resolveKeyRuntimeState({ ...baseKey, startsAt: new Date(+now + 60000) }, null, now).errorCode, "KEY_NOT_YET_ACTIVE");
  assert.equal(resolveKeyRuntimeState({ ...baseKey, expiresAt: new Date(+now - 1000) }, null, now).errorCode, "API_KEY_EXPIRED");
  assert.equal(resolveKeyRuntimeState({ ...baseKey, creditBalanceUsd: 0 }, null, now).errorCode, "INSUFFICIENT_CREDITS");
  assert.equal(resolveKeyRuntimeState({ ...baseKey, lifetimeSpendLimitUsd: 1 }, null, now).errorCode, "LIFETIME_SPEND_LIMIT");
  assert.equal(resolveKeyRuntimeState({ ...baseKey, maxTotalRequests: 10 }, null, now).errorCode, "QUOTA_EXHAUSTED");

  // Buyer serializer must never leak ownerKeyId, clientId, internal _id, upstreamChannel, or webhook secrets
  const buyerSafe = sanitizeBuyerApiKey({ ...baseKey, ownerKeyId: "ROOT_SECRET", clientId: "TOP_SECRET", upstreamChannel: "app", webhookUrl: "https://internal.webhook/hook" }, { active: true } as AccessKeyDoc);
  const raw = JSON.stringify(buyerSafe);
  for (const hidden of ["ak_1", "ROOT_SECRET", "TOP_SECRET", "secret-hash", "internal.webhook", "upstreamChannel"]) {
    assert.ok(!raw.includes(hidden), `Leaked ${hidden}`);
  }
  assert.equal(buyerSafe.webhookConfigured, true);
  assert.equal(buyerSafe.billingMode, "prepaid");
});

test("dual upstream channel routing prioritizes App key on auto failover, rotates round-robin, and isolates sandbox", async t => {
  const prevApp = process.env.LEAKOSINT_APP_TOKEN;
  const prevApi = process.env.LEAKOSINT_API_TOKEN;
  process.env.LEAKOSINT_APP_TOKEN = "app_tok_test";
  process.env.LEAKOSINT_API_TOKEN = "api_tok_test";
  t.after(() => {
    if (prevApp === undefined) delete process.env.LEAKOSINT_APP_TOKEN; else process.env.LEAKOSINT_APP_TOKEN = prevApp;
    if (prevApi === undefined) delete process.env.LEAKOSINT_API_TOKEN; else process.env.LEAKOSINT_API_TOKEN = prevApi;
  });

  const auto = resolveUpstreamCandidates("auto");
  assert.deepEqual(auto.map(c => c.keyMode), ["app", "personal"]);
  const appOnly = resolveUpstreamCandidates("app");
  assert.deepEqual(appOnly.map(c => c.keyMode), ["app"]);
  const rr1 = resolveUpstreamCandidates("round_robin")[0].keyMode;
  const rr2 = resolveUpstreamCandidates("round_robin")[0].keyMode;
  assert.notEqual(rr1, rr2);

  const sb = buildSandboxSearchResponse({ query: "user@example.org", limit: 100 });
  assert.equal(sb.totalCostUsd, 0);
  assert.equal(sb.results[0].totalResults, 1);
});

test("standalone offline buyer HTML kit escapes untrusted text and restricts endpoints cleanly", () => {
  const html = buildBuyerApiKitHtml({
    keyName: '<script>alert("xss")</script>',
    allowedOffers: ["pan_decoder", "bank_post"],
  });
  assert.ok(!html.includes('<script>alert("xss")</script>'));
  assert.match(html, /&lt;script&gt;alert/);
  assert.ok(html.includes(deploymentApi));
  assert.ok(html.includes("api.oxint.in"));
  assert.ok(!html.includes("LEAKOSINT_"));
  assert.ok(!/"search":/.test(html));
  assert.ok(/"tools":/.test(html));
});
