import { NextRequest, NextResponse } from 'next/server';
import { getStrengthRecord, updateStrengthRecord } from '@/lib/store';
import { deleteStrengthWorkout, saveStrengthWorkout } from '@/lib/strength-api';

/** Save a workout from the builder to a record with no running plan. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const record = await getStrengthRecord(id);
  if (!record) {
    return NextResponse.json({ error: 'Workouts not found' }, { status: 404 });
  }
  return saveStrengthWorkout(request, record, (updates) => updateStrengthRecord(id, updates));
}

/** Remove one of this record's workouts. Body: { id }. Sessions already logged against it stay in strengthLog. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const record = await getStrengthRecord(id);
  if (!record) {
    return NextResponse.json({ error: 'Workouts not found' }, { status: 404 });
  }
  return deleteStrengthWorkout(request, record, (updates) => updateStrengthRecord(id, updates));
}
