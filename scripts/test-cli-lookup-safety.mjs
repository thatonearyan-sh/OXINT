// Runs ONLY against a disposable loopback replica and mock site.
import {MongoClient} from 'mongodb';import assert from 'node:assert/strict';import {randomBytes} from 'node:crypto';import {spawnSync} from 'node:child_process';import {mkdtempSync,mkdirSync,writeFileSync,copyFileSync,readFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const uri=process.env.OXINT_TEST_MONGO_URI||'',name=process.env.OXINT_TEST_DB||'',base=process.env.OXINT_TEST_SITE_URL||'';
if(!/^mongodb:\/\/127\.0\.0\.1:\d+\/\?replicaSet=testset$/.test(uri)||!/^oxint_cli_[a-z0-9_]+$/.test(name)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Refusing nondisposable test environment');
const m=await MongoClient.connect(uri),db=m.db(name),suffix=randomBytes(6).toString('hex'),ip='10.12.'+parseInt(suffix.slice(0,2),16)+'.1';
async function request(path,body,token,source=ip){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-forwarded-for':source,...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()}}
async function signup(email,source){const c=(await request('/api/captcha',undefined,undefined,source)).body,match=c.prompt.match(/(\d+)\s*([+−-])\s*(\d+)/);assert(match);const r=await request('/api/register',{fullName:'Safety Test',email,challengeToken:c.challengeToken,challengeAnswer:String(match[2]==='+'?+match[1]+ +match[3]:+match[1]- +match[3])},undefined,source);assert.equal(r.status,200,JSON.stringify(r.body));return r.body.passcode}
try{
 const email=`safety-${suffix}@example.org`,code=await signup(email,ip),doc=await db.collection('access_keys').findOne({email});
 await db.collection('access_keys').updateOne({_id:doc._id},{$set:{creditsUsd:5,dailyFreeLimit:0,dailyFreeUsed:0,dailyFreeDate:new Date().toISOString().slice(0,10),maxSessions:4,allowedOffers:['email'],cliWalletApproved:true}});
 await db.collection('sessions').deleteMany({keyId:doc._id});const tokens=[];for(let i=0;i<2;i++){const r=await request('/api/cli',{passcode:code});assert.equal(r.status,200,JSON.stringify(r.body));tokens.push(r.body.session)}
 const query=`once-${suffix}@example.org`,payload={query};
 const simultaneous=await Promise.all(tokens.map(t=>request('/api/cli/lookup-v2',payload,t)));const success=simultaneous.find(r=>r.status===200);assert(success,JSON.stringify(simultaneous));assert(simultaneous.every(r=>r.status===200||r.body.code==='LOOKUP_OUTCOME_UNKNOWN'));
 const cost=success.body.totalCostUsd;assert(cost>0);let account=await db.collection('access_keys').findOne({_id:doc._id});assert(Math.abs(account.creditsUsd-(5-cost))<1e-6,'one charge');
 const replay=await request('/api/cli/lookup-v2',payload,tokens[1]);assert.equal(replay.status,200,JSON.stringify(replay.body));assert.equal(replay.body.cliReplayed,true);assert.equal(replay.body.cliOperationId,success.body.cliOperationId);
 account=await db.collection('access_keys').findOne({_id:doc._id});assert(Math.abs(account.creditsUsd-(5-cost))<1e-6,'replay was not charged');
 const raw=JSON.stringify(await db.collection('cli_lookup_receipts').find({}).toArray());assert(!raw.includes(query)&&!raw.includes('local-fixture@example.org'),'receipt not plaintext');
 const bad=await request('/api/cli/lookup-v2',{query,limit:50},tokens[0]);assert.equal(bad.body.code,'LOOKUP_OUTCOME_UNKNOWN');
 // One account cannot acknowledge another account's receipt, and the same query is isolated by account.
 const otherEmail=`safety-other-${suffix}@example.org`,otherIp=ip.replace(/\.1$/,'.2'),otherCode=await signup(otherEmail,otherIp),otherLogin=await request('/api/cli',{passcode:otherCode},undefined,otherIp);assert.equal(otherLogin.status,200,JSON.stringify(otherLogin.body));const otherToken=otherLogin.body.session;
 await request('/api/cli/lookup-ack',{operationId:success.body.cliOperationId},otherToken,otherIp);assert.equal(await db.collection('cli_lookup_receipts').countDocuments({_id:success.body.cliOperationId}),1,'other account cannot remove receipt');
 const otherLookup=await request('/api/cli/lookup-v2',payload,otherToken,otherIp);assert.equal(otherLookup.status,200,JSON.stringify(otherLookup.body));assert.notEqual(otherLookup.body.cliOperationId,success.body.cliOperationId);await request('/api/cli/lookup-ack',{operationId:otherLookup.body.cliOperationId},otherToken,otherIp);
 // Expired receipt does not release the lock or start a second charge.
 await db.collection('cli_lookup_receipts').updateOne({_id:success.body.cliOperationId},{$set:{expiresAt:new Date(Date.now()-1000)}});
 const expired=await request('/api/cli/lookup-v2',payload,tokens[0]);assert.equal(expired.body.code,'LOOKUP_OUTCOME_UNKNOWN');
 await db.collection('cli_lookup_receipts').updateOne({_id:success.body.cliOperationId},{$set:{expiresAt:new Date(Date.now()+60000)}});
 const ack=await request('/api/cli/lookup-ack',{operationId:success.body.cliOperationId},tokens[0]);assert.equal(ack.status,200);assert.equal(await db.collection('cli_lookup_receipts').countDocuments({_id:success.body.cliOperationId}),0);
 const next=await request('/api/cli/lookup-v2',payload,tokens[1]);assert.equal(next.status,200,JSON.stringify(next.body));assert.notEqual(next.body.cliOperationId,success.body.cliOperationId);
 await request('/api/cli/lookup-ack',{operationId:success.body.cliOperationId},tokens[0]);
 const replay2=await request('/api/cli/lookup-v2',payload,tokens[0]);assert.equal(replay2.body.cliOperationId,next.body.cliOperationId,'stale acknowledgement cannot delete a later operation');
 await request('/api/cli/lookup-ack',{operationId:next.body.cliOperationId},tokens[0]);
 await db.collection('access_keys').updateOne({_id:doc._id},{$set:{dailyFreeLimit:0,cliWalletApproved:false}});
 const unapproved=await request('/api/cli/lookup-v2',{query:`approval-${suffix}@example.org`},tokens[0]);assert.equal(unapproved.body.code,'CLI_WALLET_APPROVAL_REQUIRED');assert.equal(await db.collection('cli_pending_lookups').countDocuments({ownerId:doc._id}),0,'approval rejection must release lock');
 // Two independently settled targets must consume the remaining free unit before wallet funds.
 await db.collection('access_keys').updateOne({_id:doc._id},{$set:{creditsUsd:5,dailyFreeLimit:1,dailyFreeUsed:0,cliWalletApproved:true}});
 const free=await request('/api/cli/lookup-v2',{query:`mixed-free-${suffix}@example.org`},tokens[0]);assert.equal(free.status,200,JSON.stringify(free.body));assert.equal(free.body.totalCostUsd,0);assert.equal(free.body.dailyFreeRemaining,0);
 await request('/api/cli/lookup-ack',{operationId:free.body.cliOperationId},tokens[0]);
 const paid=await request('/api/cli/lookup-v2',{query:`mixed-paid-${suffix}@example.org`},tokens[0]);assert.equal(paid.status,200,JSON.stringify(paid.body));assert(paid.body.totalCostUsd>0);assert(Math.abs(paid.body.remainingCreditsUsd-(5-paid.body.totalCostUsd))<1e-6);
 await request('/api/cli/lookup-ack',{operationId:paid.body.cliOperationId},tokens[0]);
 // Equivalent smart-normalized phone representations cannot acquire separate locks.
 await db.collection('access_keys').updateOne({_id:doc._id},{$set:{allowedOffers:['email','phone']}});
 const phone=await request('/api/cli/lookup-v2',{query:'+91 98765 43210'},tokens[0]);assert.equal(phone.status,200,JSON.stringify(phone.body));
 const normalizedPhone=await request('/api/cli/lookup-v2',{query:'+919876543210'},tokens[1]);assert.equal(normalizedPhone.body.code,'LOOKUP_OUTCOME_UNKNOWN','equivalent formatted target must not charge again');
 await request('/api/cli/lookup-ack',{operationId:phone.body.cliOperationId},tokens[0]);
 // Unknown failures retain a durable lock even when retried in another session.
 const failed=await request('/api/cli/lookup-v2',{query:'failure-fixture@example.org'},tokens[0]);assert.equal(failed.body.code,'LOOKUP_OUTCOME_UNKNOWN');
 const failedAgain=await request('/api/cli/lookup-v2',{query:'failure-fixture@example.org'},tokens[1]);assert.equal(failedAgain.body.code,'LOOKUP_OUTCOME_UNKNOWN');
 const locks=JSON.stringify(await db.collection('cli_pending_lookups').find({ownerId:doc._id}).toArray());assert(!locks.includes('failure-fixture@example.org'));
 // Real CLI processes against the disposable service, with isolated fake keyrings.
 const tmp=mkdtempSync(join(tmpdir(),'oxint-safety-cli-'));try{
  const py=join(tmp,'py');mkdirSync(py);writeFileSync(join(py,'keyring.py'),`import os
class Backend:
 priority=1
Backend.__module__='keyring.backends.SecretService'
values={}
def get_keyring():return Backend()
def get_password(s,k):return os.environ['OXINT_TEST_SESSION'] if k=='session' else values.get((s,k))
def set_password(s,k,v):values[(s,k)]=v
def delete_password(s,k):values.pop((s,k),None)
`);
  const nd=join(tmp,'node');mkdirSync(nd);const packageInfo=JSON.parse(readFileSync('developer/node/package.json','utf8'));for(const f of [...packageInfo.files,'package.json'])copyFileSync(join('developer/node',f),join(nd,f));const kr=join(nd,'node_modules/@napi-rs/keyring');mkdirSync(kr,{recursive:true});writeFileSync(join(kr,'package.json'),'{"type":"module","main":"index.js"}');writeFileSync(join(kr,'index.js'),`const v=new Map();export class Entry{constructor(s,k){this.k=s+':'+k;this.name=k}getPassword(){return this.name==='session'?process.env.OXINT_TEST_SESSION:v.get(this.k)||null}setPassword(x){v.set(this.k,x)}deletePassword(){v.delete(this.k)}}`);
  const env={...process.env,OXINT_SITE_URL:base,OXINT_TEST_SESSION:tokens[0],PYTHONPATH:py+':'+process.cwd()+'/developer/python',XDG_DATA_HOME:join(tmp,'data'),XDG_CONFIG_HOME:join(tmp,'config'),OXINT_NO_UPDATE_CHECK:'1'};
  for(const [runtime,exe,args] of [['Python','python',['-m','oxint.cli','search',`python-${suffix}@example.org`]],['Node',process.execPath,[join(nd,'cli.js'),'search',`node-${suffix}@example.org`]]]){
   const p=spawnSync(exe,args,{env,encoding:'utf8',timeout:60000});assert.equal(p.status,0,runtime+': '+p.stderr);const out=JSON.parse(p.stdout);assert(out.cliOperationId&&out.totalCostUsd>0,runtime+' billing receipt');assert.equal(await db.collection('cli_pending_lookups').countDocuments({ownerId:doc._id,operationId:out.cliOperationId}),0,runtime+' receipt acknowledged');
  }
 }finally{rmSync(tmp,{recursive:true,force:true})}
 const cities=await request('/api/cli/locations',undefined,tokens[0]);assert.equal(cities.status,200);assert(cities.body.countries.find(c=>c.code==='IN').states.find(s=>s.name==='Jharkhand'));
 console.log('PASS: concurrent duplicate suppression, encrypted receipt replay, stale ack safety, receipt cleanup, mixed free/wallet accounting, unknown-outcome lock, account isolation, expired receipts, approval, actual Python/Node CLI receipts and location catalog.');
}finally{await m.close()}
