import { NextResponse } from 'next/server';
import { FORM_WINDOW_DAYS } from '@/lib/form-trends';
import {
  exchangeGarminCode,
  fetchGarminUserId,
  garminConfigured,
  garminRedirectUri,
  openToken,
  requestGarminBackfill,
} from '@/lib/garmin-oauth';
import {
  getFormRecord,
  getGarminUserRecord,
  setFormRecord,
  setGarminUserRecord,
  takeGarminAuthState,
} from '@/lib/store';

/** Garmin sends the athlete back here after they agree (or decline) to link their account. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const auth = await takeGarminAuthState(url.searchParams.get('state') ?? '');
  if (!auth) return NextResponse.redirect(new URL('/app/running-form/new', request.url));

  const back = new URL(`/app/running-form/${auth.recordId}`, request.url);
  const code = url.searchParams.get('code');
  if (!code || !garminConfigured()) {
    back.searchParams.set('garmin', 'declined');
    return NextResponse.redirect(back);
  }

  try {
    const record = await getFormRecord(auth.recordId);
    if (!record) return NextResponse.redirect(new URL('/app/running-form/new', request.url));

    const tokens = await exchangeGarminCode(code, auth.verifier, garminRedirectUri(request.url));
    const token = openToken(tokens.accessToken);
    const userId = await fetchGarminUserId(token);

    // One Garmin account feeds one record. Linking it here unlinks it from an older record.
    const previous = await getGarminUserRecord(userId);
    if (previous && previous !== record.id) {
      const old = await getFormRecord(previous);
      if (old?.garmin) {
        const { garmin: _removed, ...rest } = old;
        await setFormRecord(rest);
      }
    }
    await setGarminUserRecord(userId, record.id);
    await setFormRecord({ ...record, garmin: { userId, ...tokens, connectedAt: new Date().toISOString() } });
    await requestGarminBackfill(token, FORM_WINDOW_DAYS);
    back.searchParams.set('garmin', 'connected');
  } catch (e) {
    console.error('Garmin link failed:', e instanceof Error ? e.message : 'unknown error');
    back.searchParams.set('garmin', 'failed');
  }
  return NextResponse.redirect(back);
}
