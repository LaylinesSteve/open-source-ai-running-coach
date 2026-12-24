import { NextResponse } from 'next/server';
import { hasAccess } from '@/lib/auth';
import { OS_COUNTERS, OS_DATE_RE, OS_LIMITS, type GymSyncRequest, type GymSyncResponse } from '@/lib/os-types';
import { countAttempt, hasStore } from '@/lib/store';
import { StreamfitError, streamfitConfigured, streamfitSetupError, syncGym } from '@/lib/streamfit';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** One gym sync call. The page repeats a full call until `done` is true (the history import). */
export async function POST(request: Request) {
  if (!(await hasAccess())) {
    return NextResponse.json({ error: 'Enter your passkey to continue.' }, { status: 401 });
  }
  if (!hasStore()) {
    return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  }
  if (!(await streamfitConfigured())) {
    // With only the old email sign-in values, the message explains the captcha.
    const setup = streamfitSetupError();
    return NextResponse.json({ error: setup.message, code: setup.code }, { status: 503 });
  }
  if ((await countAttempt(OS_COUNTERS.gymSync, 3600)) > OS_LIMITS.gymSyncPerHour) {
    return NextResponse.json(
      { error: 'Too many gym syncs in one hour. Try again later.', code: 'limit' },
      { status: 429 }
    );
  }

  const body = ((await request.json().catch(() => ({}))) ?? {}) as GymSyncRequest;
  const today =
    typeof body.today === 'string' && OS_DATE_RE.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);

  try {
    const result = await syncGym({ today, light: body.light === true });
    if (result === 'locked') {
      return NextResponse.json(
        { error: 'A gym sync is in progress. Try again in a minute.', code: 'locked' },
        { status: 409 }
      );
    }
    const response: GymSyncResponse = { ok: true, ...result };
    return NextResponse.json(response);
  } catch (e) {
    if (e instanceof StreamfitError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: 502 });
    }
    // The cause is not logged in full: it must not put account data in the logs.
    console.error('Gym sync failed:', e instanceof Error ? e.name : 'unknown error');
    return NextResponse.json({ error: 'The gym sync failed. Try again.' }, { status: 500 });
  }
}
