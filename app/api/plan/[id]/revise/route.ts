import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { deleteKeys, getJson, getPlan, setJson, updatePlan, type PlanRecord } from '@/lib/store';
import { requirePlanAccess } from '@/lib/auth';
import {
  baselineFitnessFromRunLog,
  buildStravaContextForPlan,
  getAccessTokenForPlan,
  revisePlanWithAI,
} from '@/lib/ai-plan';
import { fetchStravaActivities } from '@/lib/strava';
import { planWeeksToHtml, type PlanWeek } from '@/lib/plan-generator';
import { diffPlanWeeks, weeksStamp, withWeeksSnapshot } from '@/lib/plan-weeks';
import { athleteToday, withDatedDayLabels } from '@/lib/training-week-calendar';
import { coachContextForPlan } from '@/lib/os-coach';

/** A coach change that waits for the athlete's yes. One for each plan; a new preview replaces it. */
interface Proposal {
  id: string;
  request: string;
  weeks: PlanWeek[];
  coachSummary: string;
  /** weeksStamp of the plan that the proposal was made for. */
  base: string;
  refreshedStravaSummary?: string;
}

const PROPOSAL_TTL_SEC = 60 * 60;
const proposalKey = (planId: string) => `plan-proposal:${planId}`;

/** Saves the coach's weeks as the plan. The weeks before the change go to the history, so the change can be undone. */
async function saveRevision(
  plan: PlanRecord,
  currentWeeks: PlanWeek[],
  change: { request: string; weeks: PlanWeek[]; coachSummary: string; refreshedStravaSummary?: string }
): Promise<string> {
  const { weeks, coachSummary, request: userRequest } = change;
  const html = planWeeksToHtml(weeks, plan.raceName, plan.raceDate, plan.raceUrl, plan.distance || 'Marathon');
  const now = new Date().toISOString();
  const revisionRequests = [...(plan.revisionRequests || []), { at: now, request: userRequest }].slice(-20);
  const coachEntry = { at: now, summary: coachSummary || plan.coachSummary || '' };
  const coachSummaryHistory = [...(plan.coachSummaryHistory || []), coachEntry].slice(-20);
  await updatePlan(plan.id, {
    generatedHtml: html,
    coachSummary: coachSummary || plan.coachSummary,
    weeks: weeks.length,
    weeksData: weeks,
    weeksDataHistory: withWeeksSnapshot(plan.weeksDataHistory, {
      at: now,
      reason: `Before revision: ${userRequest.slice(0, 120)}`,
      weeksData: currentWeeks,
      coachSummary: plan.coachSummary,
    }),
    ...(change.refreshedStravaSummary ? { stravaSummaryText: change.refreshedStravaSummary } : {}),
    revisionRequests,
    coachSummaryHistory,
  });
  return now;
}

/**
 * Ask the coach for a plan change.
 * - { request }: the coach rewrites the plan and the plan is saved at once.
 * - { request, preview: true }: the coach rewrites the plan, nothing is saved. The answer lists what would change.
 * - { apply: "<preview id>" }: saves that preview, if the plan did not change after it was made.
 * - { discard: "<preview id>" }: removes that preview.
 */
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

  const body = await request.json().catch(() => ({}));

  if (body.discard !== undefined) {
    // Only the preview that the caller names is removed: a discard from an old tab keeps a newer preview.
    const waiting = await getJson<Proposal | null>(proposalKey(planId));
    if (waiting && waiting.id === body.discard) await deleteKeys(proposalKey(planId));
    return NextResponse.json({ ok: true });
  }

  const currentWeeks = plan.weeksData;
  if (!currentWeeks || currentWeeks.length < 1) {
    return NextResponse.json({ error: 'No plan data to revise' }, { status: 400 });
  }

  if (body.apply !== undefined) {
    if (typeof body.apply !== 'string' || !body.apply) return NextResponse.json({ error: 'The preview id is not valid.' }, { status: 400 });
    const proposal = await getJson<Proposal | null>(proposalKey(planId));
    if (!proposal || proposal.id !== body.apply || !Array.isArray(proposal.weeks) || proposal.weeks.length < 1) {
      return NextResponse.json({ error: 'This preview is not available any more. Ask your coach again.' }, { status: 410 });
    }
    if (proposal.base !== weeksStamp(currentWeeks)) {
      await deleteKeys(proposalKey(planId));
      return NextResponse.json({ error: 'The plan changed after this preview was made. Ask your coach again.' }, { status: 409 });
    }
    const undoAt = await saveRevision(plan, currentWeeks, proposal);
    await deleteKeys(proposalKey(planId));
    return NextResponse.json({ ok: true, undoAt });
  }

  const userRequest = typeof body.request === 'string' ? body.request.trim() : '';
  if (!userRequest) {
    return NextResponse.json({ error: 'Request text is required' }, { status: 400 });
  }

  // Rebuild the Strava context on every revision: the stored text was anchored to the plan's length when
  // it was first generated, so after a revision changes the length its "pre-plan baseline" covers the wrong weeks.
  let stravaSummary = plan.stravaSummaryText || '';
  let refreshedStravaSummary: string | undefined;
  if (plan.stravaRefreshToken || plan.ownerUserId) {
    try {
      const accessToken = await getAccessTokenForPlan(plan);
      if (accessToken) {
        const activities = await fetchStravaActivities(accessToken);
        refreshedStravaSummary = buildStravaContextForPlan(activities, plan.raceDate, currentWeeks.length);
        stravaSummary = refreshedStravaSummary;
      }
    } catch {
      // keep the stored summary
    }
  }

  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: 'AI not configured' }, { status: 503 });
  }

  try {
    const baselineBlock = baselineFitnessFromRunLog(plan.runLog ?? []);
    const stravaForRevise = [stravaSummary, baselineBlock].filter(Boolean).join('\n\n');

    const today = athleteToday(body.today);
    // Gym classes and recovery data. Empty for every plan except the owner's linked private plan.
    const extra = await coachContextForPlan(planId, today);

    const { weeks, coachSummary } = await revisePlanWithAI(
      plan,
      stravaForRevise,
      currentWeeks,
      userRequest,
      today,
      extra.text
    );

    // Any value of 'preview' that is not false asks for a preview: a wrong value must not save the plan.
    if (body.preview !== undefined && body.preview !== false) {
      const proposal: Proposal = {
        id: randomUUID(),
        request: userRequest,
        weeks,
        coachSummary,
        base: weeksStamp(currentWeeks),
        ...(refreshedStravaSummary ? { refreshedStravaSummary } : {}),
      };
      await setJson(proposalKey(planId), proposal, PROPOSAL_TTL_SEC);
      // Old plans can have day labels with no date. The diff matches days by the dated label.
      const diff = diffPlanWeeks(withDatedDayLabels(currentWeeks, plan.raceDate), weeks);
      return NextResponse.json({ ok: true, preview: { id: proposal.id, coachSummary, ...diff } });
    }

    const undoAt = await saveRevision(plan, currentWeeks, { request: userRequest, weeks, coachSummary, refreshedStravaSummary });
    return NextResponse.json({ ok: true, undoAt });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Revision failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
