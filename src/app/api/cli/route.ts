import { NextRequest, NextResponse } from 'next/server';
import { authenticateWithPasscode, resolveSessionFromToken, revokeSessionByToken } from '@/lib/access-control';
import { checkRateLimit, getClientIp, verifyControlPasscode, verifyPasscode } from '@/lib/auth';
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
 return NextResponse.json({ok:true,session:r.token,clientId:r.clientId,fullName:r.fullName,dailyFreeRemaining:r.dailyFreeRemaining,dailyFreeEffectiveLimit:r.dailyFreeEffectiveLimit},{headers});
}
export async function GET(req:NextRequest){
 const token=bearer(req);if(!token)return NextResponse.json({ok:false,error:'Sign in with oxint login.'},{status:401,headers});
 const ctx=await resolveSessionFromToken(token);
 if(!ctx.authenticated||ctx.role!=='key')return NextResponse.json({ok:false,error:'Session expired. Sign in again.'},{status:401,headers});
 return NextResponse.json({ok:true,clientId:ctx.clientId,fullName:ctx.fullName,dailyFreeRemaining:ctx.dailyFreeRemaining,dailyFreeEffectiveLimit:ctx.dailyFreeEffectiveLimit,resetTimezone:'UTC'},{headers});
}
export async function DELETE(req:NextRequest){const token=bearer(req);if(token)await revokeSessionByToken(token);return NextResponse.json({ok:true},{headers});}
