import { NextRequest, NextResponse } from 'next/server';
import { resolveSessionFromToken, type AccessKeyDoc } from '@/lib/access-control';
import { getMongoDb } from '@/lib/mongo';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = {'Cache-Control':'no-store'};
export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const ctx = token ? await resolveSessionFromToken(token) : null;
  if (!ctx?.authenticated || ctx.role !== 'key' || ctx.sessionKind !== 'cli' || !ctx.keyId)
    return NextResponse.json({ok:false,error:'Sign in with oxint login.'},{status:401,headers});
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ok:false,error:'Invalid request.'},{status:400,headers}); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof (body as {approved?:unknown}).approved !== 'boolean')
    return NextResponse.json({ok:false,error:'Specify an explicit approval or revocation.'},{status:400,headers});
  const approved = (body as {approved:boolean}).approved;
  const db = await getMongoDb();
  if (!db) return NextResponse.json({ok:false,error:'Approval unavailable.'},{status:503,headers});
  const result = await db.collection<AccessKeyDoc>('access_keys').updateOne({_id:ctx.keyId,active:true},{$set:{cliWalletApproved:approved,cliWalletApprovedAt:approved?new Date():null}});
  if (!result.matchedCount) return NextResponse.json({ok:false,error:'Account unavailable.'},{status:403,headers});
  return NextResponse.json({ok:true,cliWalletApproved:approved},{headers});
}
