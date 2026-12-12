import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { visitorKey } from '@/lib/gemini';
import { countAttempt, hasStore, setFormRecord } from '@/lib/store';

/** A new record is cheap, but each one stays in storage for a year, so one visitor can make a few a day. */
const MAX_PER_DAY = 10;
const DAY_SEC = 60 * 60 * 24;

/** Make an empty running form record. The response gives its id. */
export async function POST() {
  if (!hasStore()) {
    return NextResponse.json({ error: 'Saving form data is not set up on this server (no storage).' }, { status: 503 });
  }
  const visitor = (await visitorKey()) ?? 'unknown';
  if ((await countAttempt(`form-create:${visitor}`, DAY_SEC)) > MAX_PER_DAY) {
    return NextResponse.json({ error: 'You have started several form pages today. Try again tomorrow.' }, { status: 429 });
  }

  const id = randomBytes(6).toString('hex');
  await setFormRecord({ id, createdAt: new Date().toISOString(), runs: [] });
  return NextResponse.json({ ok: true, id });
}
