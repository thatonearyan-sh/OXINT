import { NextRequest, NextResponse } from 'next/server';
import { authenticateWithPasscode, resolveSessionFromToken, revokeSessionByToken } from '@/lib/access-control';
import { checkRateLimit, getClientIp, verifyControlPasscode, verifyPasscode } from '@/lib/auth';
import { getPackagePlan, getTimePassPlan, OFFER_CATALOG } from '@/lib/offers';
import { getMongoDb } from '@/lib/mongo';
export const runtime='nodejs'; export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
function bearer(req:NextRequest) {const h=req.headers.get('authorization')||'';return h.startsWith('Bearer ')?h.slice(7).trim():'';}
export async function POST(req:NextRequest){
 const rl=await checkRateLimit(req,{bucket:'cli-login',maxRequests:12,windowMs:15*60_000}); if(!rl.allowed)return NextResponse.json({ok:false,error:'Too many attempts. Try again later.'},{status:429,headers});
 let body:Record<string,unknown>;try{body=await req.json()}catch{return NextResponse.json({ok:false,error:'Invalid request.'},{status:400,headers})}
 const passcode=typeof body?.passcode==='string'?body.passcode.trim():'';
 if(!passcode || verifyControlPasscode(passcode)||verifyPasscode(passcode))return NextResponse.json({ok:false,error:'Use your personal account passcode.'},{status:401,headers});
 const r=await authenticateWithPasscode({passcode,ip:getClientIp(req),userAgent:'OXINT CLI',sessionKind:'cli'});
 if(!r.ok)return NextResponse.json({ok:false,error:r.error,conflict:!!r.conflict},{status:r.status,headers});
 if(r.role!=='key'){await revokeSessionByToken(r.token);return NextResponse.json({ok:false,error:'Use your personal account passcode.'},{status:401,headers});}
 const signedIn = await resolveSessionFromToken(r.token);
 return NextResponse.json({ok:true,session:r.token,clientId:r.clientId,cliHistoryAccount:signedIn.keyId ?? null,fullName:r.fullName,dailyFreeRemaining:r.dailyFreeRemaining,dailyFreeEffectiveLimit:r.dailyFreeEffectiveLimit},{headers});
}
export async function GET(req:NextRequest){
 const token=bearer(req);if(!token)return NextResponse.json({ok:false,error:'Sign in with oxint login.'},{status:401,headers});
 const ctx=await resolveSessionFromToken(token);
 if(!ctx.authenticated||ctx.role!=='key')return NextResponse.json({ok:false,error:'Session expired. Sign in again.'},{status:401,headers});
 const plan = getPackagePlan(ctx.planTier) || getTimePassPlan(ctx.planTier);
 let extra: Record<string, unknown> = {};
 if (req.nextUrl.searchParams.get('details') === '1' && ctx.keyId) {
  const db = await getMongoDb();
  if (!db) return NextResponse.json({ok:false,error:'Account details are temporarily unavailable.'},{status:503,headers});
  const [activeSessions, apiKeysCount, orders] = await Promise.all([
   db.collection('sessions').countDocuments({keyId:ctx.keyId,expiresAt:{$gt:new Date()}}),
   db.collection('api_keys').countDocuments({ownerKeyId:ctx.keyId}),
   db.collection('orders').find({$or:[{targetKeyId:ctx.keyId},{keyId:ctx.keyId,targetKeyId:null}]})
    .sort({createdAt:-1}).limit(5).project({orderType:1,purchaseKind:1,planId:1,amountUsd:1,status:1,createdAt:1}).toArray(),
  ]);
  extra = {activeSessions, apiKeysCount, recentOrders:orders.map(o=>({
   orderType:typeof o.orderType==='string'?o.orderType:null,
   purchaseKind:typeof o.purchaseKind==='string'?o.purchaseKind:null,
   planId:typeof o.planId==='string'?o.planId:null,
   amountUsd:typeof o.amountUsd==='number' && Number.isFinite(o.amountUsd)?o.amountUsd:null,
   status:typeof o.status==='string'?o.status:null,
   createdAt:o.createdAt instanceof Date?o.createdAt.toISOString():null,
  }))};
 }
 // Explicit, read-only self-account fields only. Never serialize the session,
 // passcode, key documents, order credentials or payment links.
 return NextResponse.json({
  ok:true, accountDetailsVersion:1, cliSearchOptionsVersion:1, cliWalletApprovalVersion:1, cliWalletApproved:ctx.cliWalletApproved === true, cliHistoryAccount:ctx.keyId ?? null,
  clientId:ctx.clientId ?? null, fullName:ctx.fullName ?? null, email:ctx.email || null,
  planTier:ctx.planTier ?? null, planName:plan?.name ?? ctx.planTier ?? null,
  passType:ctx.passType ?? 'none', passActive:Boolean(ctx.passActive), passExpiresAt:ctx.passExpiresAt ?? null,
  accountExpiresAt:ctx.accountExpiresAt ?? null, creditsUsd:ctx.creditsUsd,
  dailyFreeUsed:ctx.dailyFreeUsed, dailyFreeRemaining:ctx.dailyFreeRemaining,
  dailyFreeEffectiveLimit:ctx.dailyFreeEffectiveLimit, resetTimezone:'UTC',
  maxSessions:ctx.maxSessions ?? null, maxQueryLimit:ctx.maxQueryLimit ?? null,
  maxBatchSize:ctx.maxBatchSize ?? null, freeApiKeySlots:ctx.freeApiKeySlots ?? null,
  allowedOffers:ctx.allowedOffers,
  modules:OFFER_CATALOG.filter(offer => ctx.allowedOffers.includes(offer.id)).map(({id,label,category}) => ({id,label,category})),
  ...extra,
 },{headers});
}
export async function DELETE(req:NextRequest){const token=bearer(req);if(token)await revokeSessionByToken(token);return NextResponse.json({ok:true},{headers});}
