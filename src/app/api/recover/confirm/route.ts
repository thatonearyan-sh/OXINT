import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { generateRandomPasscode, type AccessKeyDoc, type SessionDoc } from '@/lib/access-control';
import { checkRateLimit, digestAccessPasscode } from '@/lib/auth';
import { getMongoDb } from '@/lib/mongo';
export const runtime='nodejs'; export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
type Recovery={_id:string,keyId:string,expiresAt:Date};
export async function POST(req:NextRequest) {
 const rl=await checkRateLimit(req,{bucket:'recover-confirm',maxRequests:12,windowMs:15*60_000});
 if(!rl.allowed)return NextResponse.json({ok:false,error:'Too many attempts. Try later.'},{status:429,headers});
 let token:unknown;try{token=(await req.json()).token}catch{return NextResponse.json({ok:false,error:'Invalid request.'},{status:400,headers})}
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return NextResponse.json({ok:false,error:'This recovery link is invalid or expired.'},{status:400,headers});
 const db=await getMongoDb();if(!db)return NextResponse.json({ok:false,error:'Recovery is temporarily unavailable.'},{status:503,headers});
 const digest=crypto.createHash('sha256').update(token).digest('hex');const passcode=generateRandomPasscode();let keyId='';
 try {
  await db.client.withSession(session=>session.withTransaction(async()=>{
   const col=db.collection<Recovery>('account_recovery');
   const item=await col.findOneAndDelete({_id:digest,expiresAt:{$gt:new Date()}},{session});
   if(!item)throw new Error('INVALID_LINK');
   const changed=await db.collection<AccessKeyDoc>('access_keys').updateOne({_id:item.keyId,active:true},{$set:{codeDigest:digestAccessPasscode(passcode),codePreview:passcode.slice(0,2)+'••••'+passcode.slice(-3)}},{session});
   if(!changed.matchedCount)throw new Error('INVALID_LINK');
   await db.collection<SessionDoc>('sessions').deleteMany({keyId:item.keyId},{session});
   await col.deleteMany({keyId:item.keyId},{session});keyId=item.keyId;
  }));
  if(!keyId)throw new Error('INVALID_LINK');
  return NextResponse.json({ok:true,passcode},{headers});
 }catch(e){return NextResponse.json({ok:false,error:e instanceof Error&&e.message==='INVALID_LINK'?'This recovery link is invalid or expired.':'Could not recover your account. Please try again.'},{status:e instanceof Error&&e.message==='INVALID_LINK'?400:503,headers});}
}
