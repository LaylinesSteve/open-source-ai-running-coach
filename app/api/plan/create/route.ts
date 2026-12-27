import { NextRequest, NextResponse } from 'next/server';
import { trainingFindings } from '@/lib/findings';
import { aiBudgetLeft, resolveOsActor } from '@/lib/os-access';
import { runAsActor } from '@/lib/os-actor';
import { loadLogEntries, osToday } from '@/lib/os-data';
import { getOnboard } from '@/lib/os-onboard';
import { DISTANCES } from '@/lib/plan-setup';
import { hasStore, setPlan, type PlanRecord } from '@/lib/store';
import { addDaysYmd } from '@/lib/training-log';
import { RACE_LENGTH_ERROR, buildUserPlan, checkFormPlan, currentUserPlan, lengthNote, newUserPlanId, savedUltraMiles, setupFromOnboard, withPlanBuildSlot } from '@/lib/user-plan';
import type { UserRecord } from '@/lib/users';
import { clampPlanWeeks, getDefaultWeeksForDistance } from '@/lib/race-distances';
import { randomUUID } from 'crypto';

export const dynamic = 'force-dynamic';

/**
 * What the form needs to know about the caller. A signed-in Athlete OS user gets their onboarding answers as form
 * fields, and the name of the plan that a new plan replaces. Every other caller, the owner too, gets account: null.
 */
export async function GET() {
  const who = hasStore() ? await resolveOsActor() : null;
  const user = who?.actor.kind === 'user' ? who.user : undefined;
  if (!who || !user) return NextResponse.json({ account: null });
  return runAsActor(who.actor, async () => {
    const today = await osToday();
    const [onboard, entries, plan] = await Promise.all([
      getOnboard(),
      loadLogEntries(addDaysYmd(today, -70), today).catch(() => []),
      currentUserPlan(user),
    ]);
    return NextResponse.json({
      account: 'user',
      fields: setupFromOnboard(user, onboard, trainingFindings(entries, today).avgWeekMiles),
      ultraMiles: savedUltraMiles(onboard),
      ...(plan ? { currentPlan: plan.raceName } : {}),
    });
  });
}

/**
 * A plan from the form of a signed-in user: built now and linked to their account.
 * The id and the owner are set here, never read from the request.
 */
async function createForUser(user: UserRecord, plan: PlanRecord, replace: boolean): Promise<Response> {
  if (!DISTANCES.includes(plan.distance ?? '')) return NextResponse.json({ error: 'Pick a race distance from the list.' }, { status: 400 });
  if (plan.raceDate <= (await osToday())) return NextResponse.json({ error: 'The race date must be after today.' }, { status: 400 });
  const current = await currentUserPlan(user);
  // The form says which plan goes away before it sends replacePlan. An old tab does not know about a newer plan.
  if (current && !replace) {
    return NextResponse.json(
      { error: `You already have a plan for ${current.raceName}. Submit again to replace it.`, code: 'has_plan', currentPlan: current.raceName },
      { status: 409 }
    );
  }
  const aiOn = !!process.env.GEMINI_API_KEY;
  const useAi = aiOn && (await aiBudgetLeft());
  // With no AI call left, the new plan is a template. It must not take the place of a plan that the user has.
  if (aiOn && !useAi && current) {
    return NextResponse.json(
      { error: 'Your coach has reached its limit for this hour, so we kept your current plan. Try again in an hour.', code: 'ai_limit' },
      { status: 429 }
    );
  }
  const id = newUserPlanId();
  const result = await buildUserPlan(
    user,
    {
      ...plan,
      id,
      ownerUserId: user.id,
      firstName: plan.firstName ?? user.firstName,
      lastName: plan.lastName ?? user.lastName,
      // A new plan for the same race keeps its race of the race list. The value is from the stored plan, not from the request.
      ...(current?.raceRef && current.distance === plan.distance && current.raceName.trim().toLowerCase() === plan.raceName.trim().toLowerCase() ? { raceRef: current.raceRef } : {}),
    },
    { useAi, replaces: current?.id }
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  // template: the coach did not write this plan, and the form says so. Another tab can have made the plan: then it is not this one.
  return NextResponse.json({ planId: result.planId, account: 'user', template: !useAi && result.planId === id });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const raceUrl = (body.raceUrl || '').trim();
  const raceName = (body.raceName || 'Marathon').trim();
  const raceDate = (body.raceDate || '').trim(); // YYYY-MM-DD
  const firstName = (body.firstName || '').trim() || undefined;
  const lastName = (body.lastName || '').trim() || undefined;
  const age = typeof body.age === 'number' ? body.age : (body.age ? parseInt(String(body.age), 10) : undefined);
  const gender = (body.gender || '').trim() || undefined;
  const distance = (body.distance || 'Marathon').trim() || 'Marathon';
  const goal = (body.goal || '').trim() || undefined;
  const targetTime = (body.targetTime || '').trim() || undefined;
  const additionalInfo = (body.additionalInfo || '').trim() || undefined;
  const trainingDaysPerWeek = typeof body.trainingDaysPerWeek === 'number' ? body.trainingDaysPerWeek : (body.trainingDaysPerWeek ? parseInt(String(body.trainingDaysPerWeek), 10) : undefined);
  const preferredDays = Array.isArray(body.preferredDays) ? body.preferredDays.filter((d: unknown) => typeof d === 'string') : undefined;
  const crossTraining =
    body.crossTraining === true || body.crossTraining === 'true' ? true
      : body.crossTraining === false || body.crossTraining === 'false' ? false
      : undefined;
  const crossTrainingType = (body.crossTrainingType || '').trim() || undefined;
  const currentWeeklyMiles = (body.currentWeeklyMiles || '').trim() || undefined;
  const longRunDay = (body.longRunDay || '').trim() || undefined;
  const injuriesOrLimitations = (body.injuriesOrLimitations || '').trim() || undefined;
  const preferredTimeOfDay = (body.preferredTimeOfDay || '').trim() || undefined;
  const trailVsRoad = (body.trailVsRoad || '').trim() || undefined;
  const runThisDistanceBefore = body.runThisDistanceBefore === true || body.runThisDistanceBefore === 'true' ? true : body.runThisDistanceBefore === false || body.runThisDistanceBefore === 'false' ? false : undefined;

  if (!raceDate) {
    return NextResponse.json({ error: 'Race date is required' }, { status: 400 });
  }

  const d = new Date(raceDate + 'T12:00:00');
  if (isNaN(d.getTime())) {
    return NextResponse.json({ error: 'Invalid race date' }, { status: 400 });
  }

  const rawWeeksVal = body.weeks ?? body.planWeeks;
  let weeks = getDefaultWeeksForDistance(distance);
  if (rawWeeksVal !== undefined && rawWeeksVal !== null && rawWeeksVal !== '') {
    const parsed = typeof rawWeeksVal === 'number' ? rawWeeksVal : parseInt(String(rawWeeksVal), 10);
    if (Number.isFinite(parsed)) weeks = clampPlanWeeks(parsed);
  }
  const id = randomUUID().slice(0, 8);
  const plan: PlanRecord = {
    id,
    raceUrl: raceUrl || '',
    raceName,
    raceDate,
    weeks,
    firstName,
    lastName,
    age: Number.isFinite(age) ? age : undefined,
    gender,
    distance,
    goal,
    targetTime,
    additionalInfo,
    trainingDaysPerWeek: Number.isFinite(trainingDaysPerWeek) ? trainingDaysPerWeek : undefined,
    preferredDays: preferredDays?.length ? preferredDays : undefined,
    crossTraining,
    crossTrainingType,
    currentWeeklyMiles,
    longRunDay,
    injuriesOrLimitations,
    preferredTimeOfDay,
    trailVsRoad,
    runThisDistanceBefore,
    createdAt: new Date().toISOString(),
  };

  // The owner (the passkey) and a visitor with no account keep the open plan with a link.
  const who = hasStore() ? await resolveOsActor() : null;
  const user = who?.actor.kind === 'user' ? who.user : undefined;
  if (who && user) {
    const checked = checkFormPlan(plan, body.raceMiles);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    return runAsActor(who.actor, () => withPlanBuildSlot(() => createForUser(user, checked.plan, body.replacePlan === true)));
  }

  const note = lengthNote(plan.distance, body.raceMiles);
  if (note === null) return NextResponse.json({ error: RACE_LENGTH_ERROR }, { status: 400 });
  await setPlan(note ? { ...plan, additionalInfo: [note, plan.additionalInfo].filter(Boolean).join(' ') } : plan);

  return NextResponse.json({ planId: id });
}
