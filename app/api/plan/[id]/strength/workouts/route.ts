import { NextRequest, NextResponse } from 'next/server';
import { getPlan, updatePlan } from '@/lib/store';
import { requirePlanAccess } from '@/lib/auth';
import { deleteStrengthWorkout, saveStrengthWorkout } from '@/lib/strength-api';

/** Save a workout built in the workout builder. See saveStrengthWorkout for how ids are kept or assigned. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: planId } = await params;
  const denied = await requirePlanAccess(planId);
  if (denied) return denied;
  const plan = await getPlan(planId);
  if (!plan) {
    return NextResponse.json({ error: 'Plan not found' }, { status: 404 });
  }
  return saveStrengthWorkout(request, plan, (updates) => updatePlan(planId, updates));
}

/** Remove one of this plan's workouts. Body: { id }. Sessions already logged against it stay in strengthLog. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: planId } = await params;
  const denied = await requirePlanAccess(planId);
  if (denied) return denied;
  const plan = await getPlan(planId);
  if (!plan) {
    return NextResponse.json({ error: 'Plan not found' }, { status: 404 });
  }
  return deleteStrengthWorkout(request, plan, (updates) => updatePlan(planId, updates));
}
