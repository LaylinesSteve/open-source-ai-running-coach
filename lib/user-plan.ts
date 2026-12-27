import 'server-only';
import { RACE_REF_RE } from '@/lib/plan-course';
import { raceBlock } from '@/lib/race-context';
import { raceFactsOf } from '@/lib/race-list';
import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { buildStravaContextForPlan, generatePlanWithAI } from '@/lib/ai-plan';
import type { OnboardState } from '@/lib/onboard-types';
import { osKey } from '@/lib/os-actor';
import { planDistance, ultraLength } from '@/lib/plan-distance';
import { DAYS, FIELD_LABELS, GENDERS, GOALS, PLAN_TEXT_LIMITS, RACE_LINK_ERROR, SURFACES, TIMES_OF_DAY, futureDate, raceLinkOk, type PlanSetupFields } from '@/lib/plan-setup';
import { generatePlanWeeks, planWeeksToHtml } from '@/lib/plan-generator';
import { MAX_PLAN_WEEKS, MIN_PLAN_WEEKS, getDefaultWeeksForDistance } from '@/lib/race-distances';
import { countAttempt, deleteKeys, getPlan, setPlan, type PlanRecord } from '@/lib/store';
import { fetchStravaActivities } from '@/lib/strava';
import { isUltraDistance } from '@/lib/ultra-training-prompt';
import { getPlanWeek1Monday, weekNumberFromPlanStart } from '@/lib/training-week-calendar';
import { getUser, setUserPlanId, userStravaToken, type UserRecord } from '@/lib/users';

/**
 * The plans of an Athlete OS user: the first plan from the onboarding answers, or a plan from the full form.
 * The plan belongs to the user (ownerUserId): only that user and the site owner can open it.
 */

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

/** The linked plan of the user. null when there is none, or when the record is not a plan of this user. */
export async function currentUserPlan(user: UserRecord): Promise<PlanRecord | null> {
  const plan = user.planId ? await getPlan(user.planId) : null;
  return plan?.ownerUserId === user.id ? plan : null;
}

/** An id for the plan of a user: 16 hex characters. The id of a private plan must not be easy to guess. */
export function newUserPlanId(): string {
  return randomBytes(8).toString('hex');
}

/**
 * Runs one plan build for the current user. Both ways to make a plan (the short card and the full form) use it, so
 * they share one limit and one lock.
 */
export async function withPlanBuildSlot(build: () => Promise<Response>): Promise<Response> {
  // A plan build is one long AI call: a few an hour for one account is the most that a person needs.
  if ((await countAttempt(osKey('os-plan-build'), 3600)) > 6) {
    return NextResponse.json({ error: 'Too many plan builds. Try again in an hour.', code: 'limit' }, { status: 429 });
  }
  // One build at a time for an account: a second request (a double click, a second tab) waits for the first.
  const lock = osKey('os-plan-lock');
  if ((await countAttempt(lock, 180)) > 1) {
    return NextResponse.json({ error: 'Your plan is being built. Wait a minute, then reload the page.', code: 'locked' }, { status: 409 });
  }
  try {
    return await build();
  } finally {
    await deleteKeys(lock).catch(() => {});
  }
}

/** The gym answer of the onboarding as plan details. The gym days are NOT run days (preferredDays), so they are text. */
function gymDetails(onboard: OnboardState): Pick<PlanRecord, 'crossTraining' | 'crossTrainingType'> {
  const gymDays = onboard.gym?.mode === 'days' ? onboard.gym.days.map((d) => DAYS[d]).filter(Boolean) : [];
  return {
    ...(onboard.gym ? { crossTraining: onboard.gym.mode !== 'no' } : {}),
    ...(gymDays.length ? { crossTrainingType: `Gym on ${gymDays.join(', ')}`.slice(0, 80) } : {}),
  };
}

/** The length of the ultra in the saved goal, in miles. */
export function savedUltraMiles(onboard: OnboardState): number | undefined {
  return onboard.goal?.type === 'race' && onboard.goal.distance === 'Ultra' ? onboard.goal.ultraMiles : undefined;
}

const ultraNote = (miles: number | null | undefined) => (miles ? `The race is ${miles} miles long.` : '');

/**
 * The onboarding answers as fields of the full plan form. Only the fields that have an answer.
 * The length of an ultra is not here: it goes with one distance only, and the form lets the user change the distance.
 */
export function setupFromOnboard(user: UserRecord, onboard: OnboardState, avgWeekMiles: number): Partial<PlanSetupFields> {
  const gym = gymDetails(onboard);
  const distance = planDistance(onboard.goal);
  return {
    ...(user.firstName ? { firstName: user.firstName } : {}),
    ...(user.lastName ? { lastName: user.lastName } : {}),
    ...(distance ? { distance } : {}),
    ...(onboard.goal && onboard.goal.type !== 'race' ? { goal: 'Stay consistent' } : {}),
    ...(avgWeekMiles >= 1 ? { currentWeeklyMiles: `${Math.round(avgWeekMiles)}` } : {}),
    ...(gym.crossTraining !== undefined ? { crossTraining: gym.crossTraining ? ('yes' as const) : ('no' as const) } : {}),
    ...(gym.crossTrainingType ? { crossTrainingType: gym.crossTrainingType } : {}),
  };
}

export const RACE_LENGTH_ERROR = 'The race length must be more than 26.2 miles, up to 250.';

/** The length of an ultra as a note for the coach. '' for no length or another distance, null for a length that is not valid. */
export function lengthNote(distance: string | undefined, raceMiles: unknown): string | null {
  if (raceMiles === undefined || raceMiles === null || raceMiles === '' || !isUltraDistance(distance ?? '')) return '';
  const miles = ultraLength(raceMiles);
  return miles === null ? null : ultraNote(miles);
}

/**
 * Checks the details of a plan from the full form and keeps only known values, with the limits of "Tune your plan".
 * A text that is too long is an error: a silent cut would lose what the user wrote.
 * raceMiles: the length of an ultra. The coach reads it in the notes.
 */
export function checkFormPlan(plan: PlanRecord, raceMiles: unknown): { ok: true; plan: PlanRecord } | { ok: false; error: string } {
  const oneOf = <T extends string>(value: unknown, list: readonly T[]) => list.find((item) => item === value);
  // futureDate reads the first 10 characters only, so the full text must be the same.
  if (futureDate(plan.raceDate, '') !== plan.raceDate) return { ok: false, error: 'That race date is not a valid date.' };
  const note = lengthNote(plan.distance, raceMiles);
  if (note === null) return { ok: false, error: RACE_LENGTH_ERROR };
  for (const [key, max] of Object.entries(PLAN_TEXT_LIMITS) as [keyof typeof PLAN_TEXT_LIMITS, number][]) {
    const limit = key === 'additionalInfo' && note ? max - note.length - 1 : max;
    if ((plan[key]?.length ?? 0) > limit) return { ok: false, error: `"${FIELD_LABELS[key]}" is too long. Keep it to ${limit} characters.` };
  }
  if (!raceLinkOk(plan.raceUrl)) return { ok: false, error: RACE_LINK_ERROR };
  if (plan.age !== undefined && !(Number.isInteger(plan.age) && plan.age >= 10 && plan.age <= 100)) return { ok: false, error: 'Enter an age from 10 to 100.' };
  const runDays = plan.trainingDaysPerWeek;
  if (runDays !== undefined && !(Number.isInteger(runDays) && runDays >= 2 && runDays <= 7)) return { ok: false, error: 'Run days a week must be 2 to 7.' };
  const days = DAYS.filter((d) => plan.preferredDays?.includes(d));
  return {
    ok: true,
    plan: {
      ...plan,
      gender: oneOf(plan.gender, GENDERS),
      goal: oneOf(plan.goal, GOALS),
      preferredDays: days.length ? days : undefined,
      longRunDay: oneOf(plan.longRunDay, DAYS),
      preferredTimeOfDay: oneOf(plan.preferredTimeOfDay, TIMES_OF_DAY),
      trailVsRoad: oneOf(plan.trailVsRoad, SURFACES),
      additionalInfo: [note, plan.additionalInfo].filter(Boolean).join(' ') || undefined,
    },
  };
}

/**
 * What the user logged by hand on a plan: strength sessions, their own workouts and manual runs. It is stored on the
 * plan only, so a new plan takes it along. The Strava runs come back with the next sync.
 */
function handLogs(old: PlanRecord, raceDate: string, totalWeeks: number): Partial<PlanRecord> {
  const planStart = getPlanWeek1Monday(raceDate, totalWeeks);
  const runs = (old.runLog ?? []).filter((r) => r.stravaId === 0).map((r) => ({ ...r, weekNum: weekNumberFromPlanStart(r.date, planStart) }));
  return {
    ...(old.strengthLog?.length ? { strengthLog: old.strengthLog } : {}),
    ...(old.strengthWorkouts?.length ? { strengthWorkouts: old.strengthWorkouts } : {}),
    ...(runs.length ? { runLog: runs } : {}),
  };
}

export async function createFirstPlan(user: UserRecord, onboard: OnboardState, input: FirstPlanInput): Promise<FirstPlanResult> {
  // This way makes the first plan only: a second call returns the plan that exists. The full form can replace it.
  const existing = await currentUserPlan(user);
  if (existing) return { ok: true, planId: existing.id, ai: false };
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

  const typed = ultraNote(savedUltraMiles(onboard));
  const plan: PlanRecord = {
    id: newUserPlanId(),
    ownerUserId: user.id,
    raceUrl: '',
    raceName: (input.raceName ?? '').trim().slice(0, 80) || `My ${onboard.goal?.distance === 'Ultra' ? 'ultra' : distance}`,
    raceDate,
    weeks,
    firstName: user.firstName,
    lastName: user.lastName,
    distance,
    ...(input.avgWeekMiles && input.avgWeekMiles >= 1 ? { currentWeeklyMiles: `${Math.round(input.avgWeekMiles)}` } : {}),
    ...gymDetails(onboard),
    ...(typed ? { additionalInfo: typed } : {}),
    createdAt: new Date().toISOString(),
  };
  return buildUserPlan(user, plan, { useAi: input.useAi });
}

/**
 * Makes the weeks of a new plan, saves the plan and links it to the user.
 * The caller makes the record: its id is new, and ownerUserId is the signed-in user. Neither comes from a request.
 * replaces: the id of the linked plan that this plan takes the place of. The old plan record stays, and what the user
 * logged by hand on it is copied to the new plan.
 */
export async function buildUserPlan(user: UserRecord, plan: PlanRecord, options: { useAi: boolean; replaces?: string }): Promise<FirstPlanResult> {
  const { raceDate, weeks } = plan;
  const distance = plan.distance || 'Marathon';
  let planWeeks = generatePlanWeeks(new Date(`${raceDate}T12:00:00`), distance, weeks);
  let coachSummary: string | undefined;
  let tips: PlanRecord['tips'];
  let stravaSummaryText: string | undefined;
  if (options.useAi) {
    // A failure here is an error for the user, with a way to try again. A template plan saved in silence would look
    // like the coach's plan, and a failed Strava read would tell the coach that the athlete has no runs.
    try {
      const token = await userStravaToken(user.id);
      if (!token) return { ok: false, error: 'Strava did not answer. Connect Strava again in Connections, then build the plan.', status: 503 };
      const after = Math.floor(Date.now() / 1000) - 200 * 24 * 60 * 60;
      const activities = await fetchStravaActivities(token, 100, { after, strict: true });
      stravaSummaryText = buildStravaContextForPlan(activities, raceDate, weeks);
      // The race of the plan from the race list, when the record has one (a new plan for the same race keeps it).
      const race = plan.raceRef && RACE_REF_RE.test(plan.raceRef) ? raceBlock(await raceFactsOf(plan.raceRef).catch(() => null), plan.raceRef) : '';
      const result = await generatePlanWithAI(plan, stravaSummaryText, race);
      planWeeks = result.weeks;
      coachSummary = result.coachSummary || undefined;
      tips = result.tips?.length ? result.tips : undefined;
    } catch {
      return { ok: false, error: 'Your coach did not answer. Try again in a minute.', status: 503 };
    }
  }

  // The build can take a minute: another request (a second tab) can have made the plan in that time.
  const fresh = await getUser(user.id);
  const made = fresh ? await currentUserPlan(fresh) : null;
  if (made && made.id !== options.replaces) return { ok: true, planId: made.id, ai: false };

  const now = new Date().toISOString();
  // One write: a plan record is never stored with no weeks.
  await setPlan({
    ...plan,
    ...(made ? handLogs(made, raceDate, planWeeks.length) : {}),
    generatedHtml: planWeeksToHtml(planWeeks, plan.raceName, raceDate, plan.raceUrl, distance),
    weeks: planWeeks.length,
    weeksData: planWeeks,
    ...(stravaSummaryText ? { stravaSummaryText } : {}),
    ...(coachSummary ? { coachSummary, coachSummaryHistory: [{ at: now, summary: coachSummary.trim() }] } : {}),
    ...(tips ? { tips } : {}),
  });
  await setUserPlanId(user.id, plan.id);
  return { ok: true, planId: plan.id, ai: options.useAi };
}
