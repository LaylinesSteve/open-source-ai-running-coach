import 'server-only';
import { randomBytes } from 'node:crypto';
import { buildStravaContextForPlan, generatePlanWithAI } from '@/lib/ai-plan';
import type { OnboardState } from '@/lib/onboard-types';
import { planDistance } from '@/lib/plan-distance';
import { generatePlanWeeks, planWeeksToHtml } from '@/lib/plan-generator';
import { MAX_PLAN_WEEKS, MIN_PLAN_WEEKS, getDefaultWeeksForDistance } from '@/lib/race-distances';
import { getPlan, setPlan, type PlanRecord } from '@/lib/store';
import { fetchStravaActivities } from '@/lib/strava';
import { getUser, setUserPlanId, userStravaToken, type UserRecord } from '@/lib/users';

/**
 * The first plan of an Athlete OS user, made from the onboarding answers.
 * The plan belongs to the user (ownerUserId): only that user and the site owner can open it.
 */

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const DAY_MS = 24 * 60 * 60 * 1000;

function mondayOf(day: string): number {
  const d = new Date(`${day}T12:00:00Z`);
  return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS;
}

/** The Saturday of week N of a plan that starts in the week of today. */
function defaultRaceDate(today: string, weeks: number): string {
  return ymd(new Date(mondayOf(today) + ((weeks - 1) * 7 + 5) * DAY_MS));
}

/** The weeks from the week of today to the week of the race, both counted. The user's day, not the server clock. */
function weeksTo(today: string, raceDate: string): number {
  return Math.round((mondayOf(raceDate) - mondayOf(today)) / (7 * DAY_MS)) + 1;
}

export interface FirstPlanInput {
  raceName?: string;
  /** YYYY-MM-DD. Absent: a date from the default plan length of the distance. */
  raceDate?: string;
  today: string;
  /** Average run miles a week, from the findings. */
  avgWeekMiles?: number;
  /** false: no AI call (no key, or no budget left). The plan is the template plan. */
  useAi: boolean;
}

export type FirstPlanResult = { ok: true; planId: string; ai: boolean } | { ok: false; error: string; status: number };

export async function createFirstPlan(user: UserRecord, onboard: OnboardState, input: FirstPlanInput): Promise<FirstPlanResult> {
  const mine = async (id: string | undefined) => (id && (await getPlan(id))?.ownerUserId === user.id ? id : null);
  // One plan for each user for now: a second call returns the plan that exists.
  const existing = await mine(user.planId);
  if (existing) return { ok: true, planId: existing, ai: false };
  const distance = planDistance(onboard.goal);
  if (!distance) return { ok: false, error: 'Pick a race distance first.', status: 400 };

  let raceDate = input.raceDate;
  let weeks = getDefaultWeeksForDistance(distance);
  if (raceDate !== undefined) {
    const time = YMD_RE.test(raceDate) ? Date.parse(`${raceDate}T12:00:00Z`) : NaN;
    if (Number.isNaN(time) || ymd(new Date(time)) !== raceDate) return { ok: false, error: 'That race date is not a valid date.', status: 400 };
    weeks = weeksTo(input.today, raceDate);
    if (raceDate <= input.today) return { ok: false, error: 'The race date must be after today.', status: 400 };
    if (weeks < MIN_PLAN_WEEKS) return { ok: false, error: `That race is less than ${MIN_PLAN_WEEKS} weeks away, which is too near for a plan. Leave the date empty for a plan of the usual length.`, status: 400 };
    if (weeks > MAX_PLAN_WEEKS) return { ok: false, error: `That race is more than ${MAX_PLAN_WEEKS} weeks away. Build the plan nearer the race, or leave the date empty.`, status: 400 };
  } else {
    raceDate = defaultRaceDate(input.today, weeks);
  }

  const gymDays = onboard.gym?.mode === 'days' ? onboard.gym.days.map((d) => DAYS[d]).filter(Boolean) : [];
  const typed = onboard.goal?.distance === 'Ultra' && onboard.goal.ultraMiles ? `The race is ${onboard.goal.ultraMiles} miles long.` : '';
  const plan: PlanRecord = {
    // 16 hex characters: the id of a private plan must not be easy to guess.
    id: randomBytes(8).toString('hex'),
    ownerUserId: user.id,
    raceUrl: '',
    raceName: (input.raceName ?? '').trim().slice(0, 80) || `My ${onboard.goal?.distance === 'Ultra' ? 'ultra' : distance}`,
    raceDate,
    weeks,
    firstName: user.firstName,
    lastName: user.lastName,
    distance,
    ...(input.avgWeekMiles && input.avgWeekMiles >= 1 ? { currentWeeklyMiles: `${Math.round(input.avgWeekMiles)}` } : {}),
    ...(onboard.gym ? { crossTraining: onboard.gym.mode !== 'no' } : {}),
    // The gym days are NOT run days: preferredDays means run days, so they go in the cross-training text.
    ...(gymDays.length ? { crossTrainingType: `Gym on ${gymDays.join(', ')}`.slice(0, 80) } : {}),
    ...(typed ? { additionalInfo: typed } : {}),
    createdAt: new Date().toISOString(),
  };

  let planWeeks = generatePlanWeeks(new Date(`${raceDate}T12:00:00`), distance, weeks);
  let coachSummary: string | undefined;
  let tips: PlanRecord['tips'];
  let stravaSummaryText: string | undefined;
  if (input.useAi) {
    // A failure here is an error for the user, with a way to try again. A template plan saved in silence would look
    // like the coach's plan, and a failed Strava read would tell the coach that the athlete has no runs.
    try {
      const token = await userStravaToken(user.id);
      if (!token) return { ok: false, error: 'Strava did not answer. Connect Strava again in Connections, then build the plan.', status: 503 };
      const after = Math.floor(Date.now() / 1000) - 200 * 24 * 60 * 60;
      const activities = await fetchStravaActivities(token, 100, { after, strict: true });
      stravaSummaryText = buildStravaContextForPlan(activities, raceDate, weeks);
      const result = await generatePlanWithAI(plan, stravaSummaryText);
      planWeeks = result.weeks;
      coachSummary = result.coachSummary || undefined;
      tips = result.tips?.length ? result.tips : undefined;
    } catch {
      return { ok: false, error: 'Your coach did not answer. Try again in a minute.', status: 503 };
    }
  }

  // The build can take a minute: another request (a second tab) can have made the plan in that time.
  const fresh = await getUser(user.id);
  const made = await mine(fresh?.planId);
  if (made) return { ok: true, planId: made, ai: false };

  const now = new Date().toISOString();
  // One write: a plan record is never stored with no weeks.
  await setPlan({
    ...plan,
    generatedHtml: planWeeksToHtml(planWeeks, plan.raceName, raceDate, plan.raceUrl, distance),
    weeks: planWeeks.length,
    weeksData: planWeeks,
    ...(stravaSummaryText ? { stravaSummaryText } : {}),
    ...(coachSummary ? { coachSummary, coachSummaryHistory: [{ at: now, summary: coachSummary.trim() }] } : {}),
    ...(tips ? { tips } : {}),
  });
  await setUserPlanId(user.id, plan.id);
  return { ok: true, planId: plan.id, ai: input.useAi };
}
