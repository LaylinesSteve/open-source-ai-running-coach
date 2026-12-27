import { NextRequest, NextResponse } from 'next/server';
import { getStravaAuthUrl } from '@/lib/strava';
import { hasStore } from '@/lib/store';
import { signupOpen, startSignin } from '@/lib/users';

export const dynamic = 'force-dynamic';

/** Starts "Connect with Strava" as a sign-in. The state is random, used one time and tied to this browser. */
export async function GET(request: NextRequest) {
  if (!signupOpen() || !hasStore()) return NextResponse.json({ error: 'Sign-in is not open.' }, { status: 404 });
  const state = await startSignin(request.nextUrl.searchParams.get('tz') ?? undefined);
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin).replace(/\/$/, '');
  return NextResponse.redirect(getStravaAuthUrl(state, `${baseUrl}/api/auth/strava/signin/callback`));
}
