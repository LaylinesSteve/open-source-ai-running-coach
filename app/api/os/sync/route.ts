import { NextResponse } from 'next/server';
import { osRoute } from '@/lib/os-access';
import { isOwnerActor, osKey } from '@/lib/os-actor';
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
async function handlePOST(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });

  if ((await countAttempt(osKey(OS_COUNTERS.osSync), 60)) > OS_LIMITS.osSyncPerMinute) {
    return NextResponse.json({ error: 'Too many syncs. Wait a minute, then try again.', code: 'limit' }, { status: 429 });
  }

  const body = (await request.json().catch(() => ({}))) as OsSyncRequest | null;
  const today = await osToday(body?.today);

  // Strava counts its request limit for the whole app. A user has a slower budget, and all users together have one
  // pool, so a part of the limit stays for the owner.
  const stravaAllowed =
    isOwnerActor() || ((await countAttempt(osKey('os-sync-hour'), 3600)) <= 12 && (await countAttempt('os-sync-users', 900)) <= 30);

  // The same hourly budget as the recovery route: a user's watch is read 20 times an hour at most.
  const garminAllowed = isOwnerActor() || !recoveryConfigured() || (await countAttempt(osKey('os-recovery'), 3600)) <= 20;

  const gymOn = (await streamfitConfigured()) !== null;
  const [stravaDone, gymDone, recoveryDone] = await Promise.allSettled([
    stravaAllowed ? syncOwnerStrava() : Promise.reject(new Error('Too many Strava syncs. Try again in a few minutes.')),
    // A light sync: the history import has its own route and its own budget.
    gymOn ? syncGym({ today, light: true }) : Promise.resolve(null),
    // Garmin recovery data. syncRecovery does not throw, and a failure here stays in its own field.
    recoveryConfigured() && garminAllowed ? syncRecovery(today) : Promise.resolve(null),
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

export const POST = osRoute(handlePOST);
