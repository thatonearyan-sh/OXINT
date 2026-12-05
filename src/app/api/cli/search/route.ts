import { NextRequest } from 'next/server';
import { handleCliLookup } from '@/lib/cli-lookup-handler';
export const runtime='nodejs'; export const dynamic='force-dynamic'; export const maxDuration=60;
// Older clients promised never to charge a wallet. Preserve that contract.
export async function POST(req:NextRequest){return handleCliLookup(req,true)}
