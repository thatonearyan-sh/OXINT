import { NextRequest, NextResponse } from 'next/server';
import { resolveSessionFromToken } from '@/lib/access-control';
import { POST as search } from '@/app/api/search/route';
export const runtime='nodejs'; export const dynamic='force-dynamic'; export const maxDuration=60;
export async function POST(req:NextRequest){
 const auth=req.headers.get('authorization')||''; const token=auth.startsWith('Bearer ')?auth.slice(7).trim():'';
 const ctx=token?await resolveSessionFromToken(token):null;
 if(!ctx?.authenticated||ctx.role!=='key')return NextResponse.json({ok:false,error:'Sign in with oxint login.'},{status:401,headers:{'Cache-Control':'no-store'}});
 let body:unknown;try{body=await req.json()}catch{return NextResponse.json({ok:false,error:'Invalid request.'},{status:400})}
 if(!body||typeof body!=='object'||Array.isArray(body)||typeof (body as {query?:unknown}).query!=='string'||!(body as {query:string}).query.trim())return NextResponse.json({ok:false,error:'Enter one search query.'},{status:400});
 const requested=(body as {limit?:unknown}).limit;
 if(requested!==undefined && (typeof requested!=='number'||!Number.isInteger(requested)||requested<1||requested>100))return NextResponse.json({ok:false,error:'Limit must be a whole number from 1 to 100.'},{status:400,headers:{'Cache-Control':'no-store'}});
 const headers=new Headers(req.headers);headers.delete('cookie');headers.set('authorization','Bearer '+token);headers.set('content-type','application/json');
 const internal=new NextRequest(req.url,{method:'POST',headers,body:JSON.stringify({query:(body as {query:string}).query,limit:requested ?? 100,mode:'smart',cliFreeOnly:true})});
 return search(internal);
}
