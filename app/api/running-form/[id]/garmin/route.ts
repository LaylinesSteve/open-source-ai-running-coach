import { NextResponse } from 'next/server';
import {
  deregisterGarminUser,
  garminAccessToken,
  garminAuthorizeUrl,
  garminConfigured,
  garminRedirectUri,
  newGarminSignIn,
} from '@/lib/garmin-oauth';
import { deleteGarminUserRecord, getFormRecord, setFormRecord, setGarminAuthState } from '@/lib/store';

type Params = { params: Promise<{ id: string }> };

/** Start linking a Garmin account: send the athlete to Garmin to sign in and agree. */
export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  const back = new URL(`/app/running-form/${id}`, request.url);
  if (!garminConfigured()) {
    back.searchParams.set('garmin', 'unavailable');
    return NextResponse.redirect(back);
  }
  if (!(await getFormRecord(id))) return NextResponse.redirect(new URL('/app/running-form/new', request.url));

  const { state, verifier, challenge } = newGarminSignIn();
  await setGarminAuthState(state, { recordId: id, verifier });
  return NextResponse.redirect(garminAuthorizeUrl(state, challenge, garminRedirectUri(request.url)));
}

/** Unlink Garmin. Runs already saved stay on the page. */
export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  const record = await getFormRecord(id);
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!record.garmin) return NextResponse.json({ ok: true });

  try {
    await deregisterGarminUser((await garminAccessToken(record.garmin)).token);
  } catch (e) {
    console.error('Garmin deregistration failed:', e instanceof Error ? e.message : 'unknown error');
  }
  await deleteGarminUserRecord(record.garmin.userId);
  const { garmin: _removed, ...rest } = record;
  await setFormRecord(rest);
  return NextResponse.json({ ok: true });
}
