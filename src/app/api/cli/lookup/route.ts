import { NextRequest, NextResponse } from 'next/server';
import { handleCliLookup } from '@/lib/cli-lookup-handler';
export const runtime='nodejs'; export const dynamic='force-dynamic'; export const maxDuration=60;
// Legacy clients lack durable receipt acknowledgement; keep this endpoint free-only.
// Upgraded clients use /api/cli/lookup-v2 for protected wallet operations.
export async function POST(req:NextRequest){
 const res=await handleCliLookup(req,true);
 if(res.status===402){const body=await res.clone().json().catch(()=>null);if(body?.code==='FREE_QUOTA_EXHAUSTED')return NextResponse.json({...body,error:'Daily free allowance finished. Update the CLI to use your approved account wallet safely.'},{status:402,headers:{'Cache-Control':'no-store'}})}
 return res;
}
