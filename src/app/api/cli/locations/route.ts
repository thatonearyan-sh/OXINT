import { NextRequest, NextResponse } from 'next/server';
import { resolveSessionFromToken } from '@/lib/access-control';
import { checkRateLimit } from '@/lib/auth';
import { ADDRESS_COUNTRIES } from '@/lib/address-gen';

// This catalog is derived from exactly the same data that validates and generates addresses.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const ctx = token ? await resolveSessionFromToken(token) : null;
  const headers = { 'Cache-Control': 'no-store' };
  if (!ctx?.authenticated || ctx.role !== 'key' || ctx.sessionKind !== 'cli')
    return NextResponse.json({ ok: false, error: 'Sign in with oxint login.' }, { status: 401, headers });
  const rl = await checkRateLimit(req, { bucket: 'cli-locations', maxRequests: 40, windowMs: 60_000 });
  if (!rl.allowed) return NextResponse.json({ ok: false, error: 'Too many requests. Try again later.' }, { status: 429, headers });
  const countries = ADDRESS_COUNTRIES.map(country => ({
    code: country.code, name: country.name,
    states: country.states.map(state => ({
      name: state.state, code: state.stateCode,
      cities: state.cities.map(city => city.city),
    })),
  }));
  return NextResponse.json({ ok: true, countries }, { headers });
}
