import { NextResponse } from 'next/server';
import { osRoute } from '@/lib/os-access';
import { osKey } from '@/lib/os-actor';
import { parseGymTokenInput } from '@/lib/gym';
import { OS_COUNTERS, OS_LIMITS, type GymTokenResponse, type OsApiError } from '@/lib/os-types';
import { countAttempt, hasStore } from '@/lib/store';
import { StreamfitError, clearGymTokens, saveGymTokens } from '@/lib/streamfit';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** A body with the three token values and the expiry is much smaller than this. */
const MAX_BODY_CHARS = 2000;

function fail(status: number, error: string, code?: OsApiError['code']) {
  return NextResponse.json({ error, ...(code ? { code } : {}) }, { status });
}

/**
 * The Origin header, when the browser sends it, must be the origin of this app.
 * A page of another site then cannot make the owner's browser call this route.
 */
function originAllowed(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  const own: string[] = [];
  for (const url of [process.env.NEXT_PUBLIC_APP_URL?.trim(), request.url]) {
    try {
      if (url) own.push(new URL(url).origin);
    } catch {
      // A value that is not a URL allows nothing.
    }
  }
  if (own.includes(origin)) return true;
  // Behind a proxy the request URL can have an internal scheme or host. The Host header has the public host.
  const host = request.headers.get('host')?.trim().toLowerCase();
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** The checks that POST and DELETE share. null: the request can continue. */
async function guard(request: Request): Promise<NextResponse | null> {
  if (!hasStore()) return fail(503, 'Storage is not configured.', 'no_store');
  if (!originAllowed(request)) return fail(403, 'This request did not come from the app.', 'forbidden');
  return null;
}

/**
 * Store the token of the owner's StreamFit browser session. The Connect StreamFit bookmark sends it by way of
 * /app/os/connect. The token is checked with one StreamFit request, then stored sealed in Redis.
 * No token value goes into a log line or a response.
 */
async function handlePOST(request: Request) {
  const blocked = await guard(request);
  if (blocked) return blocked;
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return fail(415, 'Send the values as JSON.', 'bad_request');
  if ((await countAttempt(osKey(OS_COUNTERS.gymToken), 3600)) > OS_LIMITS.gymTokenPerHour) {
    return fail(429, 'Too many connect attempts in one hour. Try again later.', 'limit');
  }

  let body: unknown = null;
  try {
    const text = await request.text();
    if (text.length <= MAX_BODY_CHARS) body = JSON.parse(text);
  } catch {
    // A body that is not JSON has the wrong shape.
  }
  const tokens = parseGymTokenInput(body);
  if (!tokens) {
    return fail(400, 'The token values do not have the correct shape. Copy access-token, client and uid again.', 'bad_request');
  }

  try {
    const saved = await saveGymTokens(tokens);
    const response: GymTokenResponse = { ok: true, ...saved };
    return NextResponse.json(response);
  } catch (e) {
    if (e instanceof StreamfitError) {
      // A 401 from StreamFit: the values are wrong or the sign-in has ended. Nothing was stored.
      if (e.code === 'auth_expired') return fail(400, e.message, 'token_rejected');
      return fail(502, e.message, e.code);
    }
    // The cause is not logged in full: it must not put token values in the logs.
    console.error('Gym token save failed:', e instanceof Error ? e.name : 'unknown error');
    return fail(500, 'The token was not stored. Try again.');
  }
}

/** Remove the stored token ("Disconnect"). The STREAMFIT env values, when set, stay in use. */
async function handleDELETE(request: Request) {
  const blocked = await guard(request);
  if (blocked) return blocked;
  try {
    await clearGymTokens();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('Gym token delete failed:', e instanceof Error ? e.name : 'unknown error');
    return fail(500, 'The token was not removed. Try again.');
  }
}

export const POST = osRoute(handlePOST, { ownerOnly: true });
export const DELETE = osRoute(handleDELETE, { ownerOnly: true });
