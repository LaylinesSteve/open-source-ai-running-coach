import { NextResponse } from 'next/server';
import { deregisterGarminUser, garminAccessToken, garminConfigured } from '@/lib/garmin-oauth';
import { deleteFormRecord, getFormRecord } from '@/lib/store';

/** Delete the record, its chat and its Garmin link. Anyone with the link can do this, like every other change. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await getFormRecord(id);
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (record.garmin && garminConfigured()) {
    try {
      await deregisterGarminUser((await garminAccessToken(record.garmin)).token);
    } catch (e) {
      // The data is deleted anyway; Garmin's pings for this user then find no record and are dropped.
      console.error('Garmin deregistration failed:', e instanceof Error ? e.message : 'unknown error');
    }
  }
  await deleteFormRecord(record);
  return NextResponse.json({ ok: true });
}
