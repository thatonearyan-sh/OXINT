// Controlled local comparison only: fake upstream, disposable database and loopback servers.
import {MongoClient} from 'mongodb';import assert from 'node:assert/strict';import crypto from 'node:crypto';
const uri=process.env.OXINT_TEST_MONGO_URI||'',dbName=process.env.OXINT_TEST_DB||'',newSite=process.env.OXINT_TEST_SITE_URL||'',oldSite=process.env.OXINT_TEST_BASELINE_URL||'';
if(!/^mongodb:\/\/127\.0\.0\.1:\d+\/\?replicaSet=testset$/.test(uri)||!/^oxint_cli_[a-z0-9_]+$/.test(dbName)||![newSite,oldSite].every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)))throw Error('Refusing nondisposable test environment.');
const mongo=await MongoClient.connect(uri),db=mongo.db(dbName),suffix=crypto.randomBytes(6).toString('hex'),ip=`10.9.${parseInt(suffix.slice(0,2),16)}.1`;
async function req(base,path,body,token){const started=performance.now(),r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-forwarded-for':ip,...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),data=await r.json();return {status:r.status,data,ms:performance.now()-started}}
try{
 const cap=(await req(newSite,'/api/captcha')).data,m=cap.prompt.match(/(\d+)\s*([+−-])\s*(\d+)/);assert(m);const email=`perf-${suffix}@example.org`,register=await req(newSite,'/api/register',{fullName:'Performance Fixture',email,challengeToken:cap.challengeToken,challengeAnswer:String(m[2]==='+'?+m[1]+ +m[3]:+m[1]- +m[3])});assert.equal(register.status,200);
 const doc=await db.collection('access_keys').findOne({email});await db.collection('access_keys').updateOne({_id:doc._id},{$set:{dailyFreeLimit:100,dailyFreeUsed:0,allowedOffers:['email'],maxSessions:4}});
 const login=await req(newSite,'/api/cli',{passcode:register.data.passcode});assert.equal(login.status,200);const token=login.data.session,stats={old:[],new:[]};
 for(let i=0;i<12;i++){
  const order=i%2?['new','old']:['old','new'];
  for(const key of order){const base=key==='new'?newSite:oldSite,path=key==='new'?'/api/cli/lookup':'/api/cli/search';const r=await req(base,path,{query:`perf-${suffix}-${key}-${i}@example.org`},token);assert.equal(r.status,200,JSON.stringify(r.data));if(i>=2)stats[key].push(r.ms)}
 }
 for(const k of ['old','new']){stats[k].sort((a,b)=>a-b);console.log(`${k}: median ${stats[k][5].toFixed(1)} ms, range ${stats[k][0].toFixed(1)}–${stats[k][9].toFixed(1)} ms (10 local mock-upstream cold-cache samples)`)}
}finally{await mongo.close()}
