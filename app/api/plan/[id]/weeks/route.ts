import { NextRequest, NextResponse } from 'next/server';
import { getPlan, updatePlan } from '@/lib/store';
import { requirePlanAccess } from '@/lib/auth';
import { planWeeksToHtml, type PlanWeek } from '@/lib/plan-generator';
import { MAX_PLAN_WEEKS } from '@/lib/race-distances';
import { profileRunDays } from '@/lib/coach-profile';
import { enforceLongRunRules, longRunShare, parseWeeksPayload, withWeeksSnapshot } from '@/lib/plan-weeks';
import { athleteToday, withDatedDayLabels } from '@/lib/training-week-calendar';
import { isUltraDistance } from '@/lib/ultra-training-prompt';

/** Saved versions of the plan's weeks (newest last), without the week data itself. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: planId } = await params;
  const denied = await requirePlanAccess(planId);
  if (denied) return denied;
  const plan = await getPlan(planId);
  if (!plan) return NextResponse.json({ error: 'Plan not found' }, { status: 404 });
  return NextResponse.json({
    versions: (plan.weeksDataHistory ?? []).map((s) => ({ at: s.at, reason: s.reason, weeks: s.weeksData.length })),
  });
}

/**
 * Replace the plan's weeks, either with a saved version ({ restoreAt }) or with weeks sent in the body
 * ({ weeksData, coachSummary? }). The weeks being replaced are saved first, so this can be undone too.
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: planId } = await params;
  const denied = await requirePlanAccess(planId);
  if (denied) return denied;
  const plan = await getPlan(planId);
  if (!plan) return NextResponse.json({ error: 'Plan not found' }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as {
    restoreAt?: string;
    weeksData?: unknown;
    coachSummary?: unknown;
    /** What was put back, for the coach's history; replaces the generic restore note. */
    note?: unknown;
    /** With restoreAt: restore only when that version is the newest one (an Undo of the last change). */
    onlyIfNewest?: boolean;
    /** Re-shape the plan's own weeks with the long-run rules (future weeks only). */
    applyLongRunRules?: boolean;
    /** The athlete's date (YYYY-MM-DD), for applyLongRunRules. */
    today?: unknown;
  };

  let weeks: PlanWeek[];
  let coachSummary = typeof body.coachSummary === 'string' ? body.coachSummary.trim() : '';
  let source: string;
  try {
    if (body.applyLongRunRules === true) {
      if (!plan.weeksData?.length) return NextResponse.json({ error: 'No plan weeks to change' }, { status: 400 });
      const today = athleteToday(body.today);
      // The same cap as the plan prompts: more than one third for an athlete who runs 3 days or fewer.
      const runDays = profileRunDays(plan);
      const result = enforceLongRunRules(plan.weeksData, plan.raceDate, {
        ultra: isUltraDistance(plan.distance || 'Marathon'),
        after: today,
        runDays,
      });
      if (result.changed.length === 0) return NextResponse.json({ ok: true, changed: [] });
      weeks = result.weeks;
      source = `the long-run rules (weeks ${result.changed.join(', ')})`;
      body.note ||= `Applied the long-run rules to weeks ${result.changed.join(', ')}: each long run is at most ${longRunShare(runDays).words} of the week's mileage${
        isUltraDistance(plan.distance || 'Marathon') ? ', with a back-to-back long run the next day' : ''
      }. Weekly totals did not change.`;
    } else if (body.restoreAt) {
      const saved = (plan.weeksDataHistory ?? []).find((s) => s.at === body.restoreAt);
      if (!saved) return NextResponse.json({ error: 'No saved version at that time' }, { status: 404 });
      // An Undo names the change it was made for. After a later change, that restore would remove more than it says.
      if (body.onlyIfNewest === true && (plan.weeksDataHistory ?? []).at(-1)?.at !== body.restoreAt) {
        return NextResponse.json(
          { error: 'The plan changed after this, so Undo is not possible here. Open the full plan to restore a version.' },
          { status: 409 }
        );
      }
      weeks = parseWeeksPayload(saved.weeksData, MAX_PLAN_WEEKS);
      coachSummary ||= saved.coachSummary ?? '';
      source = `the saved version from ${saved.at}`;
    } else {
      weeks = parseWeeksPayload(body.weeksData, MAX_PLAN_WEEKS);
      source = 'an uploaded copy';
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Invalid weeks' }, { status: 400 });
  }

  weeks = withDatedDayLabels(weeks, plan.raceDate);
  const distance = plan.distance || 'Marathon';
  weeks[weeks.length - 1] = { ...weeks[weeks.length - 1], longRun: distance };
  const now = new Date().toISOString();
  const restoredNote =
    typeof body.note === 'string' && body.note.trim()
      ? body.note.trim().slice(0, 500)
      : `Plan restored to ${source} (${weeks.length} weeks); the change before it was undone.`;

  await updatePlan(planId, {
    weeksData: weeks,
    weeks: weeks.length,
    generatedHtml: planWeeksToHtml(weeks, plan.raceName, plan.raceDate, plan.raceUrl, distance),
    ...(coachSummary ? { coachSummary } : {}),
    weeksDataHistory: plan.weeksData?.length
      ? withWeeksSnapshot(plan.weeksDataHistory, {
          at: now,
          reason: `${body.applyLongRunRules === true ? 'Before applying' : 'Before restoring'} ${source}`,
          weeksData: plan.weeksData,
          coachSummary: plan.coachSummary,
        })
      : plan.weeksDataHistory,
    coachSummaryHistory: [...(plan.coachSummaryHistory ?? []), { at: now, summary: restoredNote }].slice(-20),
  });

  return NextResponse.json({ ok: true, weeks: weeks.length, source });
}
