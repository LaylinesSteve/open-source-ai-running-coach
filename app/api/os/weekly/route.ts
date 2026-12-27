import { NextResponse } from 'next/server';
import { osRoute } from '@/lib/os-access';
import { currentActor, osKey } from '@/lib/os-actor';
import { ownerPlanId, ownerStravaToken } from '@/lib/os-strava';
import { countAttempt, getPlan, hasStore } from '@/lib/store';
import { fetchStravaActivities } from '@/lib/strava';
import { getUser } from '@/lib/users';
import { athleteDisplayName, athleteInitials, buildWeeklyWeeksFromActivities } from '@/lib/weekly-data';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * The weekly recap of the caller, from the Strava connection of the Athlete OS: the user's sign-in, or the owner's
 * connection. The recap page needs no second Strava connect for a person who is signed in.
 */
async function handleGET() {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  // Each read is some Strava requests, and Strava counts them for the whole app.
  if ((await countAttempt(osKey('os-weekly'), 3600)) > 12) {
    return NextResponse.json({ error: 'Too many recap loads. Try again in an hour.', code: 'limit' }, { status: 429 });
  }
  const actor = currentActor();
  let auth: Awaited<ReturnType<typeof ownerStravaToken>> = null;
  try {
    auth = await ownerStravaToken();
  } catch {
    // A connection exists, but Strava did not give a token: this is not "not connected".
    return NextResponse.json({ error: 'Strava did not answer. Try again in a minute. If this stays, connect Strava again in Connections.' }, { status: 502 });
  }
  if (!auth) return NextResponse.json({ error: 'Strava is not connected. Connect it in Connections.', connected: false }, { status: 400 });

  // The name on the card: the user's Strava name, or the name on the owner's plan.
  let first: string | undefined;
  let last: string | undefined;
  if (actor.kind === 'user') {
    const user = await getUser(actor.userId).catch(() => null);
    first = user?.firstName;
    last = user?.lastName;
  } else {
    const planId = ownerPlanId();
    const plan = planId ? await getPlan(planId).catch(() => null) : null;
    first = plan?.firstName;
    last = plan?.lastName;
  }
  const athlete = { id: 0, firstname: first, lastname: last };

  try {
    const after = Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 180;
    // Strict: a failed Strava read is an error, not a recap of an athlete with no runs.
    const activities = await fetchStravaActivities(auth.token, 200, { after, strict: true });
    return NextResponse.json({
      connected: true,
      athleteName: athleteDisplayName(athlete),
      initials: athleteInitials(athlete),
      weeks: buildWeeklyWeeksFromActivities(activities, 12),
    });
  } catch {
    return NextResponse.json({ error: 'Strava did not answer. Try again in a minute.' }, { status: 502 });
  }
}

export const GET = osRoute(handleGET);
