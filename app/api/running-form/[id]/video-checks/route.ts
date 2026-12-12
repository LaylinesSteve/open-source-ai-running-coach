import { NextResponse } from 'next/server';
import { videoCheckResponse } from '@/lib/form-api';
import { getFormRecord, setFormRecord } from '@/lib/store';

async function handle(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await getFormRecord(id);
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return videoCheckResponse(request, record.videoChecks, async (videoChecks) => {
    // Read again, so runs an upload or Garmin saved meanwhile are kept.
    await setFormRecord({ ...((await getFormRecord(id)) ?? record), videoChecks });
  });
}

export const POST = handle;
export const DELETE = handle;
