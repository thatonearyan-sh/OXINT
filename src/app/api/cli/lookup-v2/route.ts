import { createHmac, randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { resolveSessionFromToken } from '@/lib/access-control';
import { checkRateLimit, getSigningSecret } from '@/lib/auth';
import { getMongoDb } from '@/lib/mongo';
import { sealSecret, openSecret } from '@/lib/sealed-secret';
import { handleCliLookup } from '@/lib/cli-lookup-handler';
import { cliLookupLockId } from '@/lib/cli-operation-id';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'no-store' };
interface PendingLookup { _id: string; ownerId: string; operationId: string; payloadHash: string; state: 'running'|'complete'|'unavailable'; createdAt: Date; }
interface Receipt { _id: string; receipt: string; expiresAt: Date; }
const digest = (value: unknown) => createHmac('sha256', getSigningSecret()).update(JSON.stringify(value)).digest('hex');
const unknown = () => NextResponse.json({ok:false,code:'LOOKUP_OUTCOME_UNKNOWN',error:'A previous lookup may still be running or its outcome is unknown. Do not repeat it; check your account and contact support.'},{status:409,headers});

// The deterministic per-account/query lock persists across sessions and process failures.
// Completed receipts are encrypted and exist only until the client acknowledges delivery.
export async function POST(req: NextRequest) {
 const auth=req.headers.get('authorization')||'';
 const token=auth.startsWith('Bearer ')?auth.slice(7).trim():'';
 const ctx=token?await resolveSessionFromToken(token):null;
 if(!ctx?.authenticated||ctx.role!=='key'||ctx.sessionKind!=='cli'||!ctx.keyId)
  return NextResponse.json({ok:false,error:'Sign in with oxint login.'},{status:401,headers});
 const rl=await checkRateLimit(req,{bucket:'cli-lookup-safety',maxRequests:45,windowMs:60_000});
 if(!rl.allowed)return NextResponse.json({ok:false,code:'CLIENT_RATE_LIMIT',error:'Too many requests. Try again later.'},{status:429,headers});
 let body: unknown;try{body=await req.json()}catch{return NextResponse.json({ok:false,error:'Invalid request.'},{status:400,headers})}
 if(!body||typeof body!=='object'||Array.isArray(body))return NextResponse.json({ok:false,error:'Invalid request.'},{status:400,headers});
 const input=body as {query?:unknown;limit?:unknown};
 if(typeof input.query!=='string'||!input.query.trim()||input.query.length>2048||/[\r\n]/.test(input.query))return NextResponse.json({ok:false,error:'Enter one lookup target, up to 2048 characters.'},{status:400,headers});
 if(input.limit!==undefined&&(typeof input.limit!=='number'||!Number.isInteger(input.limit)||input.limit<1||input.limit>100))return NextResponse.json({ok:false,error:'Limit must be a whole number from 1 to 100.'},{status:400,headers});
 const db=await getMongoDb();if(!db)return NextResponse.json({ok:false,code:'LOOKUP_UNAVAILABLE',error:'Lookup safety service unavailable. No lookup was sent.'},{status:503,headers});
 // Receipt settlement and acknowledgement require transactions; fail before charging on unsupported deployments.
 try{const hello=await db.admin().command({hello:1});if(!(hello.setName||hello.msg==='isdbgrid'||hello.serviceId)||!hello.logicalSessionTimeoutMinutes)throw Error('Transactions unavailable')}
 catch{return NextResponse.json({ok:false,code:'LOOKUP_UNAVAILABLE',error:'Lookup safety service unavailable. No lookup was sent.'},{status:503,headers})}
 const query=input.query.trim(), id=await cliLookupLockId(ctx.keyId,query), payloadHash=digest(['cli-lookup-payload',query,input.limit??100]);
 const coll=db.collection<PendingLookup>('cli_pending_lookups');
 const receipts=db.collection<Receipt>('cli_lookup_receipts');
 const operationId=id+'.'+randomUUID();
 try{await coll.insertOne({_id:id,ownerId:ctx.keyId,operationId,payloadHash,state:'running',createdAt:new Date()},{writeConcern:{w:'majority'}})}
 catch(e){
  if(!(e&&typeof e==='object'&&'code' in e&&e.code===11000))return NextResponse.json({ok:false,code:'LOOKUP_UNAVAILABLE',error:'Lookup safety service unavailable. No lookup was sent.'},{status:503,headers});
  const old=await coll.findOne({_id:id,ownerId:ctx.keyId});
  if(!old||old.payloadHash!==payloadHash||old.state!=='complete')return unknown();
  const receipt=await receipts.findOne({_id:old.operationId,expiresAt:{$gt:new Date()}});
  if(!receipt)return unknown();
  const plain=openSecret(receipt.receipt,'cli-receipt:'+old.operationId);if(!plain)return unknown();
  try{return NextResponse.json({...JSON.parse(plain),cliOperationId:old.operationId,cliReplayed:true},{headers})}catch{return unknown()}
 }
 const forwarded=new Headers(req.headers);forwarded.set('content-type','application/json');
 const internal=new NextRequest(req.url,{method:'POST',headers:forwarded,body:JSON.stringify({query,limit:input.limit})});
 let response:NextResponse;
 try{response=await handleCliLookup(internal,false)}catch{return unknown()}
 // These errors occur before a lookup is sent; release the lock for correction or approval.
 const failure = response.ok ? null : await response.clone().json().catch(()=>null);
 const definitelyNotExecuted = response.status===401 || ['BAD_JSON','CLIENT_RATE_LIMIT','FORBIDDEN_OFFER','BATCH_CAP','FREE_QUOTA_EXHAUSTED','CLI_WALLET_APPROVAL_REQUIRED','INSUFFICIENT_CREDITS'].includes(failure?.code);
 if(definitelyNotExecuted){
  try{await coll.deleteOne({_id:id,ownerId:ctx.keyId,state:'running'},{writeConcern:{w:'majority'}})}catch{return unknown()}
  return response;
 }
 if(!response.ok)return unknown();
 let payload:Record<string,unknown>;
 try{payload=await response.json()}catch{return unknown()}
 try{
  const encoded=JSON.stringify(payload);
  if(Buffer.byteLength(encoded)>9_000_000){
   const changed=await coll.updateOne({_id:id,operationId,state:'running'},{$set:{state:'unavailable'}},{writeConcern:{w:'majority'}});
   if(changed.modifiedCount!==1)return unknown();
  }else{
   await db.client.withSession(session=>session.withTransaction(async()=>{
    await receipts.insertOne({_id:operationId,receipt:sealSecret(encoded,'cli-receipt:'+operationId),expiresAt:new Date(Date.now()+24*60*60*1000)},{session});
    const changed=await coll.updateOne({_id:id,operationId,state:'running'},{$set:{state:'complete'}},{session});
    if(changed.modifiedCount!==1)throw Error('Lost operation lock');
   },{writeConcern:{w:'majority'}}));
  }
 }catch{return unknown()}
 return NextResponse.json({...payload,cliOperationId:operationId},{headers});
}
