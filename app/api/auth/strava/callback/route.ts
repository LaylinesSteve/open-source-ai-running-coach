import { NextRequest, NextResponse } from 'next/server';
import { canAccessPlan } from '@/lib/auth';
import { exchangeStravaCode } from '@/lib/strava';
import { getPlan, updatePlan } from '@/lib/store';
import { parseWeeklyOAuthState, updateWeeklySession } from '@/lib/weekly-session';

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const state = request.nextUrl.searchParams.get('state');
  const error = request.nextUrl.searchParams.get('error');

  const weeklyId = state ? parseWeeklyOAuthState(state) : null;

  if (error) {
    if (weeklyId) {
      const appUrl = new URL('/app/weekly', request.url);
      appUrl.searchParams.set('error', 'strava_denied');
      return NextResponse.redirect(appUrl);
    }
    const appUrl = new URL('/app/form', request.url);
    appUrl.searchParams.set('error', 'strava_denied');
    return NextResponse.redirect(appUrl);
  }

  if (!code || !state) {
    return NextResponse.redirect(new URL(weeklyId ? '/app/weekly' : '/app/form', request.url));
  }

  if (!weeklyId && !(await canAccessPlan(state))) {
    const unlockUrl = new URL('/app/unlock', request.url);
    unlockUrl.searchParams.set('next', `/app/plan/${state}`);
    return NextResponse.redirect(unlockUrl);
  }

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin).replace(/\/$/, '');
  const redirectUri = `${baseUrl}/api/auth/strava/callback`;

  try {
    const tokens = await exchangeStravaCode(code, redirectUri);

    if (weeklyId) {
      await updateWeeklySession(weeklyId, {
        stravaAccessToken: tokens.access_token,
        stravaRefreshToken: tokens.refresh_token,
        stravaExpiresAt: tokens.expires_at,
        athlete: tokens.athlete,
      });
      return NextResponse.redirect(new URL(`/app/weekly?id=${weeklyId}`, request.url));
    }

    const plan = await getPlan(state);
    // A plan of an Athlete OS user uses the Strava connection of that user: no token is stored on the plan.
    if (plan && !plan.ownerUserId) {
      await updatePlan(state, {
        stravaAccessToken: tokens.access_token,
        stravaRefreshToken: tokens.refresh_token,
        stravaExpiresAt: tokens.expires_at,
      });
    }
  } catch {
    if (weeklyId) {
      const appUrl = new URL('/app/weekly', request.url);
      appUrl.searchParams.set('error', 'strava_failed');
      return NextResponse.redirect(appUrl);
    }
    const appUrl = new URL('/app/form', request.url);
    appUrl.searchParams.set('error', 'strava_failed');
    return NextResponse.redirect(appUrl);
  }

  return NextResponse.redirect(new URL(`/app/plan/${state}`, request.url));
}
