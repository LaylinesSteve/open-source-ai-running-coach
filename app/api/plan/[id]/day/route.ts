import { NextRequest, NextResponse } from 'next/server';
import { getPlan, updatePlan } from '@/lib/store';
import { requirePlanAccess } from '@/lib/auth';
import { planWeeksToHtml } from '@/lib/plan-generator';
import { formatMiles, setPlanDayMiles, withWeeksSnapshot } from '@/lib/plan-weeks';
import { athleteToday } from '@/lib/training-week-calendar';

/**
 * Set the miles of one day by hand: { date: "YYYY-MM-DD", miles: number, today?: "YYYY-MM-DD" }.
 * No coach call. The weeks before the change are saved first, so the change can be undone.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: planId } = await params;
  const denied = await requirePlanAccess(planId);
  if (denied) return denied;
  const plan = await getPlan(planId);
  if (!plan) return NextResponse.json({ error: 'Plan not found' }, { status: 404 });
  if (!plan.weeksData?.length) return NextResponse.json({ error: 'No plan weeks to change' }, { status: 400 });

  const body = (await request.json().catch(() => ({}))) as { date?: unknown; miles?: unknown; today?: unknown };
  const miles = typeof body.miles === 'number' ? body.miles : typeof body.miles === 'string' && body.miles.trim() ? Number(body.miles) : NaN;
  const today = athleteToday(body.today);
  const date = String(body.date ?? '');
  // A logged day is closed for the week's balance: a change of its miles would move the goal and unbalance the other days.
  if (date === today && (plan.runLog ?? []).some((r) => r.date === today)) {
    return NextResponse.json({ error: 'Today already has a session in the log, so its miles cannot be changed.' }, { status: 400 });
  }
  let change;
  try {
    change = setPlanDayMiles(plan.weeksData, plan.raceDate, date, miles, today);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'The day did not change.' }, { status: 400 });
  }
  if (change.afterMi === change.beforeMi) return NextResponse.json({ ok: true, changed: false });

  const now = new Date().toISOString();
  const words = `${change.day}: ${formatMiles(change.beforeMi)} to ${formatMiles(change.afterMi)}`;
  await updatePlan(planId, {
    weeksData: change.weeks,
    generatedHtml: planWeeksToHtml(change.weeks, plan.raceName, plan.raceDate, plan.raceUrl, plan.distance || 'Marathon'),
    weeksDataHistory: withWeeksSnapshot(plan.weeksDataHistory, {
      at: now,
      reason: `Before day edit (${words})`,
      weeksData: plan.weeksData,
      coachSummary: plan.coachSummary,
    }),
    // The coach reads this history: it tells the coach that the athlete set this day by hand.
    coachSummaryHistory: [
      ...(plan.coachSummaryHistory ?? []),
      { at: now, summary: `The athlete set ${words} by hand (week ${change.weekNum}). Keep this day as the athlete set it.` },
    ].slice(-20),
  });
  return NextResponse.json({ ok: true, changed: true, undoAt: now, weekNum: change.weekNum });
}
