import { NextResponse } from 'next/server';
import { hasAccess } from '@/lib/auth';
import { intentDateOk } from '@/lib/gym';
import { osToday } from '@/lib/os-data';
import { setGymIntent } from '@/lib/os-store';
import type { GymIntent, OsGymIntentResponse } from '@/lib/os-types';
import { hasStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

const FIELDS = ['date', 'intent', 'today'];

/** The owner's choice for the gym class of one day: 'yes', 'no', or null to remove the choice. */
export async function POST(request: Request) {
  if (!(await hasAccess())) return NextResponse.json({ error: 'Enter your passkey to continue.' }, { status: 401 });
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });

  const body: unknown = await request.json().catch(() => null);
  const bad = (error: string) => NextResponse.json({ error, code: 'bad_request' }, { status: 400 });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('Send a date and an intent (yes, no or null).');
  const fields = body as Record<string, unknown>;
  if (Object.keys(fields).some((key) => !FIELDS.includes(key))) return bad('Send only a date, an intent and today.');
  const { date, intent } = fields;
  // The key must be there: a body with no intent is not a request to remove the choice.
  if (!('intent' in fields) || (intent !== 'yes' && intent !== 'no' && intent !== null)) {
    return bad('The intent must be yes, no or null.');
  }

  try {
    const today = await osToday(fields.today);
    if (!intentDateOk(date, today)) return bad('The date must be YYYY-MM-DD, from 2 days ago to 14 days ahead.');
    const intents = await setGymIntent(date, intent as GymIntent | null, today);
    return NextResponse.json({ ok: true, intents } satisfies OsGymIntentResponse);
  } catch {
    return NextResponse.json({ error: 'The choice was not saved. Try again.' }, { status: 500 });
  }
}
