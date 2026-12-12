import { NextRequest, NextResponse } from 'next/server';
import { getStrengthRecord, updateStrengthRecord } from '@/lib/store';
import { saveStrengthSession } from '@/lib/strength-api';

/** Save one strength session to a record with no running plan. Same rules as the plan route. */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const record = await getStrengthRecord(id);
  if (!record) {
    return NextResponse.json({ error: 'Workouts not found' }, { status: 404 });
  }
  return saveStrengthSession(request, record, (updates) => updateStrengthRecord(id, updates));
}
