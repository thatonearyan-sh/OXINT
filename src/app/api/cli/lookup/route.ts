import { NextRequest } from 'next/server';
import { handleCliLookup } from '@/lib/cli-lookup-handler';
export const runtime='nodejs'; export const dynamic='force-dynamic'; export const maxDuration=60;
// New privacy and wallet contract. An older site returns 404 without executing.
export async function POST(req:NextRequest){return handleCliLookup(req,false)}
