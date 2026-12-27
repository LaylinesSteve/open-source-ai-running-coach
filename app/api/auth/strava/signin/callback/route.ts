import { NextRequest, NextResponse } from 'next/server';
import { exchangeStravaCode } from '@/lib/strava';
import { hasStore } from '@/lib/store';
import { setSessionCookie, signupOpen, takeSignin, upsertStravaUser } from '@/lib/users';

export const dynamic = 'force-dynamic';

function back(request: NextRequest, error: 'denied' | 'state' | 'scope' | 'failed') {
  const url = new URL('/app/os/welcome', request.url);
  url.searchParams.set('error', error);
  return NextResponse.redirect(url);
}

/** The end of "Connect with Strava": makes or finds the user of the Strava athlete and signs this browser in. */
export async function GET(request: NextRequest) {
  if (!signupOpen() || !hasStore()) return NextResponse.json({ error: 'Sign-in is not open.' }, { status: 404 });
  const params = request.nextUrl.searchParams;
  // The state ends here on every path, so a callback URL cannot be used a second time.
  const signin = await takeSignin(params.get('state'));
  if (params.get('error')) return back(request, 'denied');
  const code = params.get('code');
  if (!signin || !code) return back(request, 'state');
  // The athlete can clear the activity box on Strava's page. Without activities the app has nothing to show.
  const scopes = (params.get('scope') ?? '').split(',').map((s) => s.trim());
  if (!scopes.includes('activity:read') && !scopes.includes('activity:read_all')) return back(request, 'scope');

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin).replace(/\/$/, '');
  try {
    const tokens = await exchangeStravaCode(code, `${baseUrl}/api/auth/strava/signin/callback`);
    if (!tokens.athlete) return back(request, 'failed');
    const user = await upsertStravaUser(tokens.athlete, tokens, signin.timeZone);
    await setSessionCookie(user);
  } catch {
    return back(request, 'failed');
  }
  return NextResponse.redirect(new URL('/app/os', request.url));
}
