import { NextRequest, NextResponse } from 'next/server';
import { resolveSessionFromToken } from '@/lib/access-control';
import { checkRateLimit } from '@/lib/auth';
import { toolInput, toolScopes, runTool } from '@/lib/api-input';
import { ApiError } from '@/lib/api-http';
import { executeAccountEnrichment } from '@/lib/account-enrich-handler';
export const runtime='nodejs'; export const dynamic='force-dynamic'; export const maxDuration=60;
const headers={'Cache-Control':'no-store'};
export async function POST(req:NextRequest){
 const auth=req.headers.get('authorization')||'';const token=auth.startsWith('Bearer ')?auth.slice(7).trim():'';
 const ctx=token?await resolveSessionFromToken(token):null;
 if(!ctx?.authenticated||ctx.role!=='key'||ctx.sessionKind!=='cli')return NextResponse.json({ok:false,error:'Sign in with oxint login.'},{status:401,headers});
 const rl=await checkRateLimit(req,{bucket:'cli-tools',maxRequests:40,windowMs:60_000});
 if(!rl.allowed)return NextResponse.json({ok:false,error:'Too many tool requests. Try again later.'},{status:429,headers});
 let body:Record<string,unknown>;try{body=await req.json()}catch{return NextResponse.json({ok:false,error:'Invalid request.'},{status:400,headers})}
 if(!body||typeof body!=='object'||Array.isArray(body))return NextResponse.json({ok:false,error:'Invalid request.'},{status:400,headers});
 if(body.action==='enrich'){
  const forwarded=new Headers(req.headers);forwarded.delete('cookie');forwarded.set('content-type','application/json');
  const internal=new NextRequest(req.url,{method:'POST',headers:forwarded,body:JSON.stringify({type:body.type,value:body.value})});
  return executeAccountEnrichment(internal,ctx);
 }
 try{
  const input=toolInput(body);if(!ctx.allowedOffers.includes(toolScopes[input.action]))return NextResponse.json({ok:false,error:'Your plan does not include this tool.'},{status:403,headers});
  // These analyzers match the account website's local tools, not the metered developer API.
  const result=runTool(input);return NextResponse.json({...result.body,chargedUsd:0,remainingCreditsUsd:ctx.creditsUsd},{headers});
 }catch(e){return NextResponse.json({ok:false,error:e instanceof Error?e.message:'Tool failed.'},{status:e instanceof ApiError?e.status:400,headers})}
}
