/**
 * Isolated CLI account-route integration test. Never point at a real database.
 * Start a disposable local replica set and a production-mode Next server with the
 * same MONGODB_URI and MONGODB_DB. Then set OXINT_TEST_MONGO_URI, OXINT_TEST_DB,
 * and OXINT_TEST_SITE_URL before running this script. It creates test accounts.
 */
import { MongoClient } from 'mongodb';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const uri=process.env.OXINT_TEST_MONGO_URI||'';
const dbName=process.env.OXINT_TEST_DB||'';
const base=process.env.OXINT_TEST_SITE_URL||'';
if(!/^mongodb:\/\/127\.0\.0\.1:\d+\/\?replicaSet=testset$/.test(uri)||!/^oxint_cli_[a-z0-9_]+$/.test(dbName)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)){
 console.error('Refusing to run: supply a disposable loopback test replica, oxint_cli_* database and loopback test server.');process.exit(1);
}
const client=await MongoClient.connect(uri);const db=client.db(dbName);const suffix=crypto.randomBytes(5).toString('hex');
async function req(path,body,token,ip='10.7.0.1'){
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-forwarded-for':ip,...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,data:await r.json()};
}
async function signup(email,ip){
 const c=(await req('/api/captcha',undefined,undefined,ip)).data;const m=c.prompt.match(/(\d+)\s*([+−-])\s*(\d+)/);assert(m);
 const answer=m[2]==='+'?+m[1]+ +m[3]:+m[1]- +m[3];const r=await req('/api/register',{fullName:'Account CLI Test',email,challengeToken:c.challengeToken,challengeAnswer:String(answer)},undefined,ip);assert.equal(r.status,200);return r.data.passcode;
}
try {
 const emailA=`a-${suffix}@example.org`,emailB=`b-${suffix}@example.org`;
 const a=await signup(emailA,'10.7.1.1'),b=await signup(emailB,'10.7.1.2');
 const aa=await db.collection('access_keys').findOne({email:emailA}),bb=await db.collection('access_keys').findOne({email:emailB});
 await db.collection('access_keys').updateOne({_id:aa._id},{$set:{planTier:'agency_59',creditsUsd:23.45,dailyFreeLimit:60,dailyFreeUsed:1,dailyFreeDate:new Date().toISOString().slice(0,10),maxSessions:4,maxQueryLimit:10000,maxBatchSize:25,freeApiKeySlots:1,allowedOffers:['email','address_gen'],passType:'none'}});
 await db.collection('orders').insertMany([{_id:`a-${suffix}`,targetKeyId:aa._id,keyId:aa._id,planId:'agency_59',status:'paid',amountUsd:59,createdAt:new Date(),encryptedPasscode:'TEST_ONLY_SECRET',oxapayPayUrl:'TEST_ONLY_SECRET'},{_id:`b-${suffix}`,targetKeyId:bb._id,keyId:bb._id,planId:'other-private-plan',status:'paid',amountUsd:999,createdAt:new Date()}]);
 const la=await req('/api/cli',{passcode:a}),lb=await req('/api/cli',{passcode:b});assert.equal(la.status,200);assert.equal(lb.status,200);
 const ta=la.data.session,tb=lb.data.session;assert.equal((await req('/api/cli?details=1')).status,401);assert.equal((await req('/api/keys',undefined,ta)).status,401);
 const ra=(await req('/api/cli?details=1',undefined,ta)).data,rb=(await req('/api/cli?details=1',undefined,tb)).data;
 assert.equal(ra.cliSearchOptionsVersion,1);
 for(const invalid of [0,101,1.5,'5',null]) { const rejected=await req('/api/cli/search',{query:'example.org',limit:invalid},ta); assert.equal(rejected.status,400); }
 assert.equal(ra.planName,'Agency Power');assert.equal(ra.creditsUsd,23.45);assert.equal(ra.dailyFreeRemaining,59);assert.equal(ra.dailyFreeEffectiveLimit,60);assert.equal(ra.maxSessions,4);assert.deepEqual(ra.modules.map(x=>x.id),['email','address_gen']);
 assert.equal(ra.recentOrders.length,1);assert.equal(ra.recentOrders[0].amountUsd,59);assert.equal(rb.recentOrders[0].amountUsd,999);
 assert(!JSON.stringify(ra).includes('other-private-plan'));assert(!JSON.stringify(ra).includes('TEST_ONLY_SECRET'));assert(!JSON.stringify(ra).includes(ta));
 const before=await db.collection('access_keys').findOne({_id:aa._id});assert.equal(before.creditsUsd,23.45);assert.equal(before.dailyFreeUsed,1);
 await db.collection('access_keys').updateOne({_id:aa._id},{$set:{passType:'monthly',passExpiresAt:new Date('2020-01-01T00:00:00Z'),creditsUsd:0}});
 const expired=(await req('/api/cli?details=1',undefined,ta)).data;assert.equal(expired.passActive,false);assert.equal(expired.creditsUsd,0);
 await db.collection('access_keys').updateOne({_id:aa._id},{$set:{passType:'lifetime',passExpiresAt:null,creditsUsd:null}});
 const lifetime=(await req('/api/cli?details=1',undefined,ta)).data;assert.equal(lifetime.passActive,true);assert.equal(lifetime.creditsUsd,null);
 console.log('CLI account integration: auth, isolation, plan, quota, privacy, expiry and balance passed.');
} finally {await client.close()}
