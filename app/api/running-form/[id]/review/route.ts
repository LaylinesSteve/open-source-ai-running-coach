import { NextResponse } from 'next/server';
import { formReviewResponse } from '@/lib/form-api';
import { getFormRecord, setFormRecord } from '@/lib/store';

export const maxDuration = 60;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await getFormRecord(id);
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return formReviewResponse(record.runs, record.videoChecks, async (review) => {
    // Read again, so runs that arrived while the review was written are kept.
    const latest = (await getFormRecord(id)) ?? record;
    await setFormRecord({ ...latest, review });
  });
}
