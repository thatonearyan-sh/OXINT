// Destructive only to explicitly disposable loopback test database.
import {MongoClient} from 'mongodb';import assert from 'node:assert/strict';import crypto from 'node:crypto';
const uri=process.env.OXINT_TEST_MONGO_URI||'',dbName=process.env.OXINT_TEST_DB||'',base=process.env.OXINT_TEST_SITE_URL||'';
if(!/^mongodb:\/\/127\.0\.0\.1:\d+\/\?replicaSet=testset$/.test(uri)||!/^oxint_cli_[a-z0-9_]+$/.test(dbName)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Refusing nondisposable test environment.');
const mongo=await MongoClient.connect(uri),db=mongo.db(dbName),suffix=crypto.randomBytes(5).toString('hex'), octet=parseInt(suffix.slice(0,2),16),ipDefault=`10.8.${octet}.1`,ipA=`10.8.${octet}.2`,ipB=`10.8.${octet}.3`;
async function req(path,body,token,ip=ipDefault) {const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-forwarded-for':ip,...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,data:await response.json()}}
async function signup(email,ip){const c=(await req('/api/captcha',undefined,undefined,ip)).data,m=c.prompt.match(/(\d+)\s*([+−-])\s*(\d+)/);assert(m);const r=await req('/api/register',{fullName:'Wallet Integration',email,challengeToken:c.challengeToken,challengeAnswer:String(m[2]==='+'?+m[1]+ +m[3]:+m[1]- +m[3])},undefined,ip);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.passcode}
try{
 const aEmail=`wallet-${suffix}@example.org`, bEmail=`other-${suffix}@example.org`;const a=await signup(aEmail,ipA),b=await signup(bEmail,ipB);const doc=await db.collection('access_keys').findOne({email:aEmail});
 await db.collection('access_keys').updateOne({_id:doc._id},{$set:{creditsUsd:5,dailyFreeLimit:1,dailyFreeUsed:0,dailyFreeDate:new Date().toISOString().slice(0,10),maxSessions:4,allowedOffers:['email','address_gen','pan_decoder','bank_post']}});
 await db.collection('sessions').deleteMany({keyId:doc._id});
 const tokens=[];for(let i=0;i<4;i++){const r=await req('/api/cli',{passcode:a});assert.equal(r.status,200,JSON.stringify(r.data));tokens.push(r.data.session)}
 const other=await req('/api/cli',{passcode:b});assert.equal(other.status,200);
 let r=await req('/api/cli',undefined,tokens[0]);assert.equal(r.data.cliWalletApproved,false);assert.equal(r.data.dailyFreeRemaining,1);
 const before=performance.now();r=await req('/api/cli/lookup-v2',{query:`wallet-free-${suffix}@example.org`},tokens[0]);const elapsed=performance.now()-before;assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.totalCostUsd,0);assert.equal(r.data.remainingCreditsUsd,5);assert.equal(r.data.dailyFreeRemaining,0);
 r=await req('/api/cli/lookup-v2',{query:`wallet-paid-${suffix}@example.org`},tokens[1]);assert.equal(r.status,403);assert.equal(r.data.code,'CLI_WALLET_APPROVAL_REQUIRED');assert.equal((await db.collection('access_keys').findOne({_id:doc._id})).creditsUsd,5);
 assert.equal((await req('/api/cli/consent',{approved:'yes'},tokens[0])).status,400);
 r=await req('/api/cli/consent',{approved:true},tokens[0]);assert.equal(r.data.cliWalletApproved,true);
 for(const token of tokens){r=await req('/api/cli',undefined,token);assert.equal(r.data.cliWalletApproved,true)}
 assert.equal((await req('/api/cli',undefined,other.data.session)).data.cliWalletApproved,false);
 r=await req('/api/cli/lookup',{query:'legacy-lookup-fixture@example.org'},tokens[0]);assert.equal(r.data.code,'FREE_QUOTA_EXHAUSTED');
 r=await req('/api/cli/search',{query:'old-client-fixture@example.org'},tokens[0]);assert.equal(r.data.code,'FREE_QUOTA_EXHAUSTED');assert.equal((await db.collection('access_keys').findOne({_id:doc._id})).creditsUsd,5);
 r=await req('/api/cli/lookup-v2',{query:`wallet-paid-${suffix}@example.org`},tokens[2]);assert.equal(r.status,200,JSON.stringify(r.data));assert(r.data.totalCostUsd>0);assert(Math.abs(r.data.remainingCreditsUsd-(5-r.data.totalCostUsd))<1e-6);
 let account=await db.collection('access_keys').findOne({_id:doc._id});const balance=account.creditsUsd;
 r=await req('/api/cli/lookup-v2',{query:'failure-fixture@example.org'},tokens[2]);assert(r.status>=400);account=await db.collection('access_keys').findOne({_id:doc._id});assert(Math.abs(account.creditsUsd-balance)<1e-6);
 r=await req('/api/cli/tools',{action:'address',country:'IN',count:2},tokens[3]);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.results.length,2);assert.equal(r.data.chargedUsd,0);
 r=await req('/api/cli/tools',{action:'address',country:'IN',state:'Bihar',city:'Patna',count:3},tokens[3]);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.results.length,3);for(const row of r.data.results){assert.equal(row.city,'Patna');assert(row.locality&&!row.locality.includes('Test locality'));assert.equal(row.postalCode,'800001');assert.equal(row.phone,'+91 98XX XXX XXX');}
 r=await req('/api/cli/tools',{action:'pan',pan:'ABCDE1234F'},tokens[3]);assert.equal(r.status,200,JSON.stringify(r.data));
 r=await req('/api/cli/tools',{action:'rc',rc:'XX00AA0000'},tokens[3]);assert.equal(r.status,403);
 assert.equal((await req('/api/enrich',{type:'pincode',value:'789012'},tokens[3])).status,401);
 assert.equal((await req('/api/search',{query:'restricted-fixture@example.org'},tokens[3])).status,401);
 r=await req('/api/cli/tools',{action:'enrich',type:'pincode',value:'789012'},tokens[3]);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.result.offices[0].name,'Fixture office');assert.equal(r.data.chargedUsd,0);assert.equal(r.data.remainingCreditsUsd,balance);assert.equal(await db.collection('cache_entries').countDocuments({_id:'enrich:pincode:789012'}),0);
 r=await req('/api/cli/consent',{approved:false},tokens[3]);assert.equal(r.data.cliWalletApproved,false);
 r=await req('/api/cli/lookup-v2',{query:'wallet-no-fixture@example.org'},tokens[1]);assert.equal(r.data.code,'CLI_WALLET_APPROVAL_REQUIRED');
 await db.collection('access_keys').updateOne({_id:doc._id},{$set:{creditsUsd:0.000001,cliWalletApproved:true}});
 r=await req('/api/cli/lookup-v2',{query:'wallet-insufficient@example.org'},tokens[1]);assert.equal(r.data.code,'INSUFFICIENT_CREDITS');assert(!r.data.error.includes('needs $'));
 await db.collection('access_keys').updateOne({_id:doc._id},{$set:{creditsUsd:null,cliWalletApproved:false}});
 r=await req('/api/cli/lookup-v2',{query:'unlimited-fixture@example.org'},tokens[1]);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.totalCostUsd,0);assert.equal(r.data.remainingCreditsUsd,null);assert.equal(r.data.results[0].billedCostUsd,0);
 await db.collection('access_keys').updateOne({_id:doc._id},{$set:{creditsUsd:5,cliWalletApproved:false,dailyFreeUsed:0}});
 const parallel=await Promise.all([req('/api/cli/lookup-v2',{query:'parallel-one@example.org'},tokens[0]),req('/api/cli/lookup-v2',{query:'parallel-two@example.org'},tokens[1])]);assert.deepEqual(parallel.map(x=>x.status).sort(),[200,403]);assert.equal((await db.collection('access_keys').findOne({_id:doc._id})).creditsUsd,5);
 await new Promise(r=>setTimeout(r,500));
 assert.equal(await db.collection('user_history').countDocuments({ownerKeyId:doc._id}),0);
 for(const coll of ['user_history','user_activity','cache_entries']){const docs=await db.collection(coll).find({}).toArray();const str=JSON.stringify(docs);assert(!str.includes(`wallet-free-${suffix}@example.org`));assert(!str.includes(`wallet-paid-${suffix}@example.org`))}
 console.log('PASS: four sessions share approval, account isolation, free-to-wallet, charged balance, refund, revocation, plan-scoped tools, and no CLI history/cache.');console.log(`Mock upstream first lookup ${Math.round(elapsed)}ms; not a production benchmark.`);
}finally{await mongo.close()}
