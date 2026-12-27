import { NextResponse } from 'next/server';
import { parseGymLevel } from '@/lib/gym';
import { trainingFindings } from '@/lib/findings';
import type { OnboardView } from '@/lib/onboard-types';
import { osRoute } from '@/lib/os-access';
import { currentActor } from '@/lib/os-actor';
import { loadLogEntries, osToday } from '@/lib/os-data';
import { loadTrainingSnapshot } from '@/lib/os-load';
import { getOnboard, saveOnboard } from '@/lib/os-onboard';
import { getOsStravaState } from '@/lib/os-store';
import { hasStore } from '@/lib/store';
import { addDaysYmd, mondayOf } from '@/lib/training-log';
import { getUser } from '@/lib/users';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** The findings and the saved answers of the caller. The log must be synced first (POST /api/os/sync). */
async function handleGET(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  const actor = currentActor();
  const today = await osToday(new URL(request.url).searchParams.get('today') ?? undefined);
  const [state, entries, load, strava, user] = await Promise.all([
    getOnboard(),
    loadLogEntries(addDaysYmd(today, -70), today).catch(() => []),
    loadTrainingSnapshot(today, parseGymLevel(undefined), loadLogEntries).catch(() => null),
    getOsStravaState().catch(() => ({}) as Awaited<ReturnType<typeof getOsStravaState>>),
    actor.kind === 'user' ? getUser(actor.userId) : Promise.resolve(null),
  ]);
  const result = trainingFindings(entries, today, load);
  const view: OnboardView = {
    today,
    state,
    findings: result.findings,
    runs: result.runs,
    avgWeekMiles: result.avgWeekMiles,
    ...(user?.firstName ? { firstName: user.firstName } : {}),
    ...(result.effort ? { effort: { miles: result.effort.miles, seconds: result.effort.seconds } } : {}),
    ...(strava.lastError ? { stravaError: strava.lastError } : {}),
  };
  return NextResponse.json(view);
}

/** Saves answers. { done: true } ends the onboarding. */
async function handlePOST(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  const body = (await request.json().catch(() => null)) as { state?: unknown; done?: unknown } | null;
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Send the answers as JSON.' }, { status: 400 });
  const state = await saveOnboard(body.state, body.done === true, mondayOf(await osToday()));
  return NextResponse.json({ ok: true, state });
}

export const GET = osRoute(handleGET);
export const POST = osRoute(handlePOST);
