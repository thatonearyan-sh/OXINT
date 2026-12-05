import {MongoClient} from 'mongodb';import assert from 'node:assert/strict';import {randomBytes} from 'node:crypto';
const uri=process.env.OXINT_TEST_MONGO_URI||'',dbName=process.env.OXINT_TEST_DB||'',base=process.env.OXINT_TEST_SITE_URL||'';
if(!/^mongodb:\/\/127\.0\.0\.1:\d+\/$/.test(uri)||!/^oxint_cli_[a-z0-9_]+$/.test(dbName)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Refusing nondisposable test environment.');
const dbClient=await MongoClient.connect(uri),db=dbClient.db(dbName),suffix=randomBytes(6).toString('hex'),email=`standalone-${suffix}@example.org`;
async function req(path,body,token){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-forwarded-for':`10.25.${parseInt(suffix.slice(0,2),16)}.1`,...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()}}
try{
 const cap=(await req('/api/captcha')).body,m=cap.prompt.match(/(\d+)\s*([+−-])\s*(\d+)/);assert(m);const reg=await req('/api/register',{fullName:'Standalone Test',email,challengeToken:cap.challengeToken,challengeAnswer:String(m[2]==='+'?+m[1]+ +m[3]:+m[1]- +m[3])});assert.equal(reg.status,200,JSON.stringify(reg.body));
 const doc=await db.collection('access_keys').findOne({email});await db.collection('access_keys').updateOne({_id:doc._id},{$set:{creditsUsd:5,dailyFreeLimit:0,dailyFreeUsed:0,cliWalletApproved:true,allowedOffers:['email']}});await db.collection('sessions').deleteMany({keyId:doc._id});
 const login=await req('/api/cli',{passcode:reg.body.passcode});assert.equal(login.status,200,JSON.stringify(login.body));const r=await req('/api/cli/lookup-v2',{query:'no-charge@example.org'},login.body.session);assert.equal(r.status,503);assert.equal(r.body.code,'LOOKUP_UNAVAILABLE');
 const after=await db.collection('access_keys').findOne({_id:doc._id});assert.equal(after.creditsUsd,5);assert.equal(after.dailyFreeUsed,0);assert.equal(await db.collection('cli_pending_lookups').countDocuments({ownerId:doc._id}),0);
 console.log('PASS: unsupported standalone MongoDB rejects protected lookups before quota, wallet, or upstream execution.');
}finally{await dbClient.close()}
