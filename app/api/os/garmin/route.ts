import { NextResponse } from 'next/server';
import { checkGarminKey } from '@/lib/garmin';
import { osRoute } from '@/lib/os-access';
import { currentActor, osKey } from '@/lib/os-actor';
import { RECOVERY_KEYS } from '@/lib/recovery-types';
import { LOAD_KEYS } from '@/lib/load-types';
import { countAttempt, deleteKeys, hasStore } from '@/lib/store';
import { setUserGarminKey } from '@/lib/users';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ATTEMPTS_PER_HOUR = 10;

/** Another site cannot send this request: it needs a JSON body, and a browser sends that across sites only after a check that this app does not allow. */
function jsonOnly(request: Request): boolean {
  return (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

/**
 * Connects the Garmin watch of the signed-in user. Body: { key }, the personal API key that the user made in
 * Garmin Connect. Garmin tests the key; a good key is sealed and stored on the user record. It is never sent back.
 */
async function handlePOST(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  if (!jsonOnly(request)) return NextResponse.json({ error: 'Send JSON.' }, { status: 415 });
  const actor = currentActor();
  // The owner's key is a setting of the site, not a stored value.
  if (actor.kind !== 'user') return NextResponse.json({ error: 'Set GARMIN_PERSONAL_API_KEY where the app is hosted.' }, { status: 400 });
  if ((await countAttempt(osKey('os-garmin-connect'), 3600)) > ATTEMPTS_PER_HOUR) {
    return NextResponse.json({ error: 'Too many attempts. Try again in an hour.', code: 'limit' }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { key?: unknown } | null;
  const key = typeof body?.key === 'string' ? body.key.trim() : '';
  // Printable ASCII only: another character cannot go in a request header.
  if (!/^[\x21-\x7e]{16,600}$/.test(key)) {
    return NextResponse.json({ error: 'That does not look like a Garmin key. Copy the whole key from Garmin Connect.' }, { status: 400 });
  }
  const result = await checkGarminKey(key);
  if (result === 'refused') return NextResponse.json({ error: 'Garmin does not know this key. Make a new key and paste it again.' }, { status: 400 });
  if (result === 'error') return NextResponse.json({ error: 'Garmin did not answer. Try again in a minute.' }, { status: 502 });
  await setUserGarminKey(actor.userId, key);
  // A new key can be another Garmin account: the days and the heart-rate zones of the old key do not mix with it.
  await deleteKeys(osKey(RECOVERY_KEYS.days), osKey(LOAD_KEYS.threshold)).catch(() => {});
  return NextResponse.json({ ok: true });
}

/** Disconnects the watch: the key and the stored recovery days of the user are removed. */
async function handleDELETE(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  if (!jsonOnly(request)) return NextResponse.json({ error: 'Send JSON.' }, { status: 415 });
  const actor = currentActor();
  if (actor.kind !== 'user') return NextResponse.json({ error: 'Remove GARMIN_PERSONAL_API_KEY where the app is hosted.' }, { status: 400 });
  await setUserGarminKey(actor.userId, null);
  // The stored recovery days and the heart-rate zones of the watch do not stay after a disconnect.
  // A failed delete is an error for the user, who can press Disconnect again.
  try {
    await deleteKeys(osKey(RECOVERY_KEYS.days), osKey(LOAD_KEYS.threshold));
  } catch {
    return NextResponse.json({ error: 'Your key is removed, but the stored days are not. Try again.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export const POST = osRoute(handlePOST);
export const DELETE = osRoute(handleDELETE);
