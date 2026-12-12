import { NextRequest, NextResponse } from 'next/server';
import { getPlan } from '@/lib/store';
import { requirePlanAccess } from '@/lib/auth';
import { draftStrengthWorkout } from '@/lib/strength-api';

/** Draft a workout from a plain-language request. Nothing is saved: the builder shows the draft for review. */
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
  return draftStrengthWorkout(request, plan, planId);
}
