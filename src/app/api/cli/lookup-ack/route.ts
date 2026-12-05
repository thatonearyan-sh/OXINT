import { NextRequest, NextResponse } from 'next/server';
import { resolveSessionFromToken } from '@/lib/access-control';
import { getMongoDb } from '@/lib/mongo';
import { checkRateLimit } from '@/lib/auth';
export const runtime='nodejs'; export const dynamic='force-dynamic';
export async function POST(req:NextRequest){
 const headers={'Cache-Control':'no-store'};const auth=req.headers.get('authorization')||'';const token=auth.startsWith('Bearer ')?auth.slice(7).trim():'';
 const ctx=token?await resolveSessionFromToken(token):null;
 if(!ctx?.authenticated||ctx.role!=='key'||ctx.sessionKind!=='cli'||!ctx.keyId)return NextResponse.json({ok:false,error:'Sign in with oxint login.'},{status:401,headers});
 const rl=await checkRateLimit(req,{bucket:'cli-lookup-ack',maxRequests:90,windowMs:60_000});if(!rl.allowed)return NextResponse.json({ok:false,error:'Too many requests. Try again later.'},{status:429,headers});
 let body:unknown;try{body=await req.json()}catch{return NextResponse.json({ok:false,error:'Invalid request.'},{status:400,headers})}
 const id=(body&&typeof body==='object'&&!Array.isArray(body)?(body as {operationId?:unknown}).operationId:null);
 if(typeof id!=='string'||!/^[a-f0-9]{64}\.[a-f0-9-]{36}$/.test(id))return NextResponse.json({ok:false,error:'Invalid operation.'},{status:400,headers});
 const db=await getMongoDb();if(!db)return NextResponse.json({ok:false,error:'Safety service unavailable.'},{status:503,headers});
 const lockId=id.slice(0,64);
 await db.client.withSession(session=>session.withTransaction(async()=>{
  const deleted=await db.collection('cli_pending_lookups').deleteOne({_id:lockId as never,operationId:id,ownerId:ctx.keyId,state:{$in:['complete','unavailable']}},{session});
  if(deleted.deletedCount)await db.collection('cli_lookup_receipts').deleteOne({_id:id as never},{session});
 },{writeConcern:{w:'majority'}}));
 return NextResponse.json({ok:true},{headers});
}
