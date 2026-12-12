import { NextRequest, NextResponse } from 'next/server';
import { getStrengthRecord } from '@/lib/store';
import { draftStrengthWorkout } from '@/lib/strength-api';

/** Draft a workout for a record with no running plan. Without a plan the coach has no race details, only the request. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const record = await getStrengthRecord(id);
  if (!record) {
    return NextResponse.json({ error: 'Workouts not found' }, { status: 404 });
  }
  return draftStrengthWorkout(request, {}, id);
}
