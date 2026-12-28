import { NextResponse } from 'next/server';
import { osRoute } from '@/lib/os-access';
import { isOwnerActor, osKey } from '@/lib/os-actor';
import { osToday } from '@/lib/os-data';
import { loadRunDetails } from '@/lib/os-run-detail';
import type { OsRunDetails } from '@/lib/os-trends-types';
import { countAttempt, hasStore } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Each call can make 4 Strava requests, and Strava counts them for the whole app. */
const CALLS_PER_HOUR = 30;
/** All users together, so a part of the Strava limit stays for the owner and for the sync. */
const POOL_PER_15_MIN = 20;
const POOL_PER_DAY = 200;

/**
 * True when this call can ask Strava. loadRunDetails asks only when it is about to read runs, so a call that
 * reads the store only, or that finds another call at work, does not use the budget.
 */
async function allowFetch(): Promise<boolean> {
  if ((await countAttempt(osKey('os-run-detail'), 3600)) > CALLS_PER_HOUR) return false;
  if (isOwnerActor()) return true;
  // The pool keys have no actor in the name: one count for all users.
  if ((await countAttempt('os-run-detail-users', 900)) > POOL_PER_15_MIN) return false;
  return (await countAttempt('os-run-detail-users-day', 86_400)) <= POOL_PER_DAY;
}

function send(body: OsRunDetails | { error: string; code?: string }, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

/**
 * The drift, zones and splits of the caller's runs. Each call reads a few runs from Strava and keeps them,
 * so the page calls again while `pending` is above 0 and `stopped` is not set.
 */
async function handlePOST(request: Request) {
  if (!hasStore()) return send({ error: 'Storage is not configured.', code: 'no_store' }, 503);
  const body = (await request.json().catch(() => null)) as { today?: unknown } | null;
  // osToday accepts a client date only as YYYY-MM-DD and within one day of the server date.
  const today = await osToday(body?.today);
  try {
    // Above a limit the answer is the stored runs, with no Strava request and `stopped: 'limit'`.
    return send(await loadRunDetails(today, { allowFetch }));
  } catch {
    // The log or the store did not answer. The cards show their empty state.
    return send({ runs: [], pending: 0, stopped: 'error' });
  }
}

export const POST = osRoute(handlePOST);
