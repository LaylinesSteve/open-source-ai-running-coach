import { NextResponse } from 'next/server';
import { hasAccess } from '@/lib/auth';
import { osToday } from '@/lib/os-data';
import { recoveryConfigured, syncRecovery } from '@/lib/os-recovery';
import { NoStravaError, syncOwnerStrava } from '@/lib/os-strava';
import {
  OS_COUNTERS,
  OS_LIMITS,
  type GymSyncResult,
  type OsSyncPart,
  type OsSyncRequest,
  type OsSyncResponse,
  type StravaSyncResult,
} from '@/lib/os-types';
import { countAttempt, hasStore } from '@/lib/store';
import { StreamfitError, streamfitConfigured, streamfitSetupError, syncGym } from '@/lib/streamfit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function toPart<T extends object>(settled: PromiseSettledResult<T | 'locked'>, fallback: string): OsSyncPart<T> {
  if (settled.status === 'fulfilled') {
    if (settled.value === 'locked') return { ok: false, error: 'A sync is in progress.', code: 'locked' };
    return { ok: true, ...settled.value };
  }
  const e: unknown = settled.reason;
  const error = (e instanceof Error && e.message ? e.message : fallback).slice(0, 300);
  if (e instanceof NoStravaError) return { ok: false, error, code: 'no_strava' };
  return e instanceof StreamfitError ? { ok: false, error, code: e.code } : { ok: false, error };
}

/** The gym part when no sync can start: not set up, or only the email sign-in values (StreamFit's sign-in needs a captcha). */
function gymOff(): OsSyncPart<GymSyncResult> {
  const setup = streamfitSetupError();
  return setup.code === 'not_configured'
    ? { ok: false, error: 'StreamFit is not set up.', code: 'not_configured' }
    : { ok: false, error: setup.message, code: setup.code };
}

/** Sync the sources. One failed source does not fail the other, so the answer is always 200. */
export async function POST(request: Request) {
  if (!(await hasAccess())) return NextResponse.json({ error: 'Enter your passkey to continue.' }, { status: 401 });
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });

  if ((await countAttempt(OS_COUNTERS.osSync, 60)) > OS_LIMITS.osSyncPerMinute) {
    return NextResponse.json({ error: 'Too many syncs. Wait a minute, then try again.', code: 'limit' }, { status: 429 });
  }

  const body = (await request.json().catch(() => ({}))) as OsSyncRequest | null;
  const today = await osToday(body?.today);

  const gymOn = (await streamfitConfigured()) !== null;
  const [stravaDone, gymDone, recoveryDone] = await Promise.allSettled([
    syncOwnerStrava(),
    // A light sync: the history import has its own route and its own budget.
    gymOn ? syncGym({ today, light: true }) : Promise.resolve(null),
    // Garmin recovery data. syncRecovery does not throw, and a failure here stays in its own field.
    recoveryConfigured() ? syncRecovery(today) : Promise.resolve(null),
  ]);

  const strava = toPart<StravaSyncResult>(stravaDone, 'Strava sync failed.');
  const gym: OsSyncPart<GymSyncResult> =
    gymDone.status === 'fulfilled' && gymDone.value === null
      ? gymOff()
      : toPart<GymSyncResult>(gymDone as PromiseSettledResult<GymSyncResult | 'locked'>, 'Gym sync failed.');

  const response: OsSyncResponse = { ok: true, syncedAt: new Date().toISOString(), strava, gym };
  if (recoveryDone.status === 'rejected') {
    response.recovery = { ok: false, error: 'Garmin sync failed.' };
  } else if (recoveryDone.value) {
    const { ok, days, error } = recoveryDone.value;
    response.recovery = ok ? { ok, days } : { ok, error };
  }
  return NextResponse.json(response);
}
