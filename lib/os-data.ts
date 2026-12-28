import 'server-only';

import { isPrivatePlan } from '@/lib/auth';
import { classPlan, cleanGymIntents, parseGymLevel, planNamesGym } from '@/lib/gym';
import { gymPicks, lowDayReason } from '@/lib/gym-picks';
import type { LoadSnapshot } from '@/lib/load-types';
import { notesSignature, rulesNotes } from '@/lib/os-coach';
import { loadTrainingSnapshot } from '@/lib/os-load';
import { loadRecoverySnapshot } from '@/lib/os-recovery';
import {
  getGymClassesBetween,
  getGymIntents,
  getGymState,
  getGymUpcoming,
  getOsChat,
  getOsLinks,
  getOsStravaState,
  getStravaEntriesBetween,
} from '@/lib/os-store';
import { currentActor, osKey, ownerEnv } from '@/lib/os-actor';
import { loadFormBrief, loadFormSummary } from '@/lib/os-form';
import { getOnboard } from '@/lib/os-onboard';
import { buildLadder, plannedMidMiles, type LadderPlanWeek } from '@/lib/long-runs';
import { RACE_REF_RE, planRaceMiles } from '@/lib/plan-course';
import { raceBlock } from '@/lib/race-context';
import { raceFactsOf } from '@/lib/race-list';
import { planDistance } from '@/lib/plan-distance';
import { PLAN_TEXT_LIMITS } from '@/lib/plan-setup';
import { ownerPlanId } from '@/lib/os-strava';
import { parseWeeklyMilesRange } from '@/lib/plan-progress';
import {
  EMPTY_GYM_STATE,
  OS_DATE_RE,
  OS_KEYS,
  OS_LIFTS_MAX,
  OS_TTL_SEC,
  OS_VIEW,
  type GymClass,
  type GymIntents,
  type GymSyncState,
  type GymUpcoming,
  type OsChatMessage,
  type OsFormSummary,
  type OsLadder,
  type OsLift,
  type OsLinks,
  type OsPlanInfo,
  type OsPlanProfile,
  type OsPlanWeek,
  type OsPlannedDay,
  type OsSnapshot,
  type OsStravaState,
  type OsWeekDay,
  type StravaEntry,
  type TodayNotes,
  type TrainingEntry,
} from '@/lib/os-types';
import type { RecoverySnapshot } from '@/lib/recovery-types';
import { getJson, getPlan, getStrengthRecord, hasStore, setJson, type PlanRecord, type StrengthRecord } from '@/lib/store';
import { streamfitAuthSource, streamfitChannelId, streamfitSignInOnly } from '@/lib/streamfit';
import { addDaysYmd, buildTrainingLog, mondayOf, toStrengthEntries, weeklyLoad } from '@/lib/training-log';
import {
  addDaysCalendar,
  getPlanWeek1Monday,
  plannedDayDate,
  toLocalYmd,
  weekNumberFromPlanStart,
} from '@/lib/training-week-calendar';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** A failed part gives its empty value, so one missing source does not break the page. */
async function soft<T>(read: () => Promise<T> | T, empty: T): Promise<T> {
  try {
    return await read();
  } catch {
    return empty;
  }
}

function validZone(zone: string | undefined): string | null {
  const value = zone?.trim();
  if (!value) return null;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

export async function osTimeZone(): Promise<string> {
  const actor = currentActor();
  // A user has their own zone. The env zones are the owner's.
  if (actor.kind === 'user') return validZone(actor.timeZone) ?? 'UTC';
  const fromEnv = validZone(ownerEnv('OS_TIME_ZONE'));
  if (fromEnv) return fromEnv;
  const state = await soft(() => getGymState(), EMPTY_GYM_STATE);
  return validZone(state?.timeZone) ?? validZone(ownerEnv('GARMIN_TIME_ZONE')) ?? 'UTC';
}

function todayIn(timeZone: string, clientToday: unknown): string {
  // The server clock is UTC on Vercel, so the date comes from the named zone.
  const zoneToday = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  if (typeof clientToday !== 'string' || !OS_DATE_RE.test(clientToday)) return zoneToday;
  const drift = Math.abs(Date.parse(clientToday + 'T00:00:00Z') - Date.parse(zoneToday + 'T00:00:00Z'));
  return drift <= DAY_MS ? clientToday : zoneToday;
}

export async function osToday(clientToday?: unknown): Promise<string> {
  return todayIn(await osTimeZone(), clientToday);
}

interface Sources {
  gym: GymClass[];
  strava: StravaEntry[];
  links: OsLinks;
  plan: PlanRecord | null;
  strengthRecord: StrengthRecord | null;
}

async function readSources(fromYmd: string, toYmd: string, tolerant: boolean): Promise<Sources> {
  const read = <T,>(fn: () => Promise<T>, empty: T) => (tolerant ? soft(fn, empty) : fn());
  // One day of margin: a class and its Strava copy can have different local dates.
  const from = addDaysYmd(fromYmd, -1);
  const to = addDaysYmd(toYmd, 1);
  const planId = ownerPlanId();
  const actor = currentActor();
  // A user sees only a plan that belongs to them, whatever id the user record holds.
  const readPlan = async (id: string) => {
    const found = await getPlan(id);
    return actor.kind === 'owner' || found?.ownerUserId === actor.userId ? found : null;
  };
  const strengthId = ownerEnv('OS_STRENGTH_ID');
  const [gym, strava, links, plan, strengthRecord] = await Promise.all([
    read<GymClass[]>(() => getGymClassesBetween(from, to), []),
    read<StravaEntry[]>(() => getStravaEntriesBetween(from, to), []),
    read<OsLinks>(() => getOsLinks(), { splits: [] }),
    read<PlanRecord | null>(() => (planId ? readPlan(planId) : Promise.resolve(null)), null),
    read<StrengthRecord | null>(
      () => (/^[a-f0-9]{12}$/.test(strengthId) ? getStrengthRecord(strengthId) : Promise.resolve(null)),
      null
    ),
  ]);
  return {
    gym: gym ?? [],
    strava: strava ?? [],
    links: links && Array.isArray(links.splits) ? links : { splits: [] },
    plan,
    strengthRecord,
  };
}

function entriesFrom(sources: Sources, fromYmd: string, toYmd: string): TrainingEntry[] {
  const strength = [
    ...toStrengthEntries(sources.plan?.strengthLog, sources.plan?.strengthWorkouts),
    ...toStrengthEntries(sources.strengthRecord?.strengthLog, sources.strengthRecord?.strengthWorkouts),
  ];
  return buildTrainingLog({ strava: sources.strava, gym: sources.gym, strength, links: sources.links }).filter(
    (e) => e.date >= fromYmd && e.date <= toYmd
  );
}

/** The merged log for a range of local dates (both ends included), newest first. */
export async function loadLogEntries(fromYmd: string, toYmd: string): Promise<TrainingEntry[]> {
  return entriesFrom(await readSources(fromYmd, toYmd, false), fromYmd, toYmd);
}

/** The owner's best lift for each movement. The newest class that shows a movement wins. */
export function liftRecords(classes: GymClass[]): OsLift[] {
  const byMovement = new Map<string, OsLift>();
  const newestFirst = classes.filter(Boolean).sort((a, b) => (b.startAt ?? '').localeCompare(a.startAt ?? ''));
  for (const c of newestFirst) {
    for (const section of Array.isArray(c.sections) ? c.sections : []) {
      const movement = section.movement?.trim();
      const best = section.myPr?.trim();
      if (!movement || !best) continue;
      const key = movement.toLowerCase();
      if (!byMovement.has(key)) byMovement.set(key, { movement, best });
    }
  }
  return [...byMovement.values()].slice(0, OS_LIFTS_MAX);
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** The stored coach notes. null for no value and for the old brief shape, which the same key held before. */
export async function getStoredNotes(): Promise<TodayNotes | null> {
  const v = await getJson<Partial<TodayNotes>>(osKey(OS_KEYS.brief));
  if (!v || typeof v !== 'object') return null;
  if (typeof v.date !== 'string' || typeof v.signature !== 'string' || typeof v.headline !== 'string' || !v.headline) return null;
  if (v.source !== 'ai' && v.source !== 'rules') return null;
  const notes: TodayNotes = {
    date: v.date,
    generatedAt: typeof v.generatedAt === 'string' ? v.generatedAt : '',
    signature: v.signature,
    headline: v.headline,
    source: v.source,
  };
  for (const key of ['run', 'gym', 'done', 'recovery', 'fuel', 'watch'] as const) {
    const text = optionalText(v[key]);
    if (text) notes[key] = text;
  }
  return notes;
}

export function setStoredNotes(notes: TodayNotes): Promise<void> {
  return setJson(osKey(OS_KEYS.brief), notes, OS_TTL_SEC.brief);
}

const NO_RECOVERY: RecoverySnapshot = { configured: false, recent: [] };

/** Plan info and the planned runs by date: the plan week of today, and the weeks next to it for yesterday and tomorrow. */
function planView(
  plan: PlanRecord | null,
  today: string
): { info: OsPlanInfo | null; planned: Map<string, OsPlannedDay>; gymDates: Set<string> } {
  const planned = new Map<string, OsPlannedDay>();
  // Every row of a day is read for the gym sign: a day can have a run row and a gym row.
  const gymDates = new Set<string>();
  const weeks = plan?.weeksData;
  if (!plan || !Array.isArray(weeks) || weeks.length === 0) return { info: null, planned, gymDates };

  const planStart = getPlanWeek1Monday(plan.raceDate, weeks.length);
  const weekNum = isNaN(planStart.getTime()) ? 0 : weekNumberFromPlanStart(today, planStart);
  const week = weekNum >= 1 ? weeks[weekNum - 1] : undefined;
  // On a Monday yesterday is in the week before; on a Sunday tomorrow is in the week after.
  for (const num of [weekNum, weekNum - 1, weekNum + 1]) {
    const rows = num >= 1 ? weeks[num - 1]?.runs : undefined;
    if (!rows || isNaN(planStart.getTime())) continue;
    const weekMonday = addDaysCalendar(planStart, (num - 1) * 7);
    for (const run of rows) {
      const date = plannedDayDate(run.day, weekMonday);
      if (!date) continue;
      const ymd = toLocalYmd(date);
      if (planNamesGym(`${run.dist ?? ''} ${run.notes ?? ''}`)) gymDates.add(ymd);
      if (planned.has(ymd)) continue;
      // From the weeks next to this one, only the rows of yesterday and tomorrow are used.
      if (num !== weekNum && ymd !== addDaysYmd(today, -1) && ymd !== addDaysYmd(today, 1)) continue;
      const day: OsPlannedDay = { dist: run.dist, notes: run.notes };
      if (run.long) day.long = true;
      if (run.coachTip) day.coachTip = run.coachTip;
      planned.set(ymd, day);
    }
  }
  const info: OsPlanInfo = {
    id: plan.id,
    raceName: plan.raceName,
    raceDate: plan.raceDate,
    totalWeeks: weeks.length,
    weekNum,
    private: isPrivatePlan(plan.id),
  };
  if (plan.distance) info.distance = plan.distance;
  if (typeof plan.raceRef === 'string' && RACE_REF_RE.test(plan.raceRef)) info.courseUrl = `/race/${plan.raceRef}`;
  if (typeof plan.raceUrl === 'string' && /^https?:\/\//i.test(plan.raceUrl)) info.raceUrl = plan.raceUrl.slice(0, 300);
  if (week?.miles) info.weekMiles = week.miles;
  if (week?.phase) info.weekPhase = week.phase;
  const band = goalBand(week?.miles);
  if (band) {
    info.weekGoalMin = band.min;
    info.weekGoalMid = band.mid;
  }
  if (week?.raceWeek) info.weekRace = true;
  return { info, planned, gymDates };
}

/** The goal of a week as numbers: "30–34 mi" gives min 30 and mid 32. null when the text has no miles. */
function goalBand(miles: unknown): { min: number; mid: number } | null {
  const band = typeof miles === 'string' ? parseWeeklyMilesRange(miles) : null;
  return band && band.max > 0 ? { min: band.min, mid: (band.min + band.max) / 2 } : null;
}

/** The details of a user's plan for the "Tune your plan" card. No token and no plan weeks. */
function profileOf(plan: PlanRecord): OsPlanProfile {
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  const out: OsPlanProfile = {
    raceName: text(plan.raceName, PLAN_TEXT_LIMITS.raceName),
    raceDate: text(plan.raceDate, 10),
    raceUrl: text(plan.raceUrl, PLAN_TEXT_LIMITS.raceUrl),
    targetTime: text(plan.targetTime, PLAN_TEXT_LIMITS.targetTime),
    trainingDaysPerWeek: typeof plan.trainingDaysPerWeek === 'number' ? plan.trainingDaysPerWeek : undefined,
    preferredDays: Array.isArray(plan.preferredDays) && plan.preferredDays.length ? plan.preferredDays.slice(0, 7) : undefined,
    longRunDay: text(plan.longRunDay, 10),
    preferredTimeOfDay: text(plan.preferredTimeOfDay, 20),
    trailVsRoad: text(plan.trailVsRoad, 20),
    injuriesOrLimitations: text(plan.injuriesOrLimitations, PLAN_TEXT_LIMITS.injuriesOrLimitations),
    age: typeof plan.age === 'number' ? plan.age : undefined,
    additionalInfo: text(plan.additionalInfo, PLAN_TEXT_LIMITS.additionalInfo),
  };
  for (const key of Object.keys(out) as (keyof OsPlanProfile)[]) if (out[key] === undefined) delete out[key];
  return out;
}

/** Most past weeks that the Plan tab can page back through. */
const MAX_PAST_WEEKS = 52;

/**
 * The plan weeks before and after the week of today: the planned run of each day, without gym data and without the log.
 * 'past' and 'later' are in week order.
 */
function otherPlanWeeks(plan: PlanRecord | null, today: string): { past: OsPlanWeek[]; later: OsPlanWeek[] } {
  const weeks = plan?.weeksData;
  if (!plan || !Array.isArray(weeks) || weeks.length === 0) return { past: [], later: [] };
  const planStart = getPlanWeek1Monday(plan.raceDate, weeks.length);
  if (isNaN(planStart.getTime())) return { past: [], later: [] };
  const weekNum = weekNumberFromPlanStart(today, planStart);
  const lastPast = Math.min(weekNum - 1, weeks.length);
  const out: OsPlanWeek[] = [];
  for (let num = Math.max(1, lastPast - MAX_PAST_WEEKS + 1); num <= weeks.length; num++) {
    if (num === weekNum) continue;
    const week = weeks[num - 1];
    const weekMonday = addDaysCalendar(planStart, (num - 1) * 7);
    const planned = new Map<string, OsPlannedDay>();
    const gymDates = new Set<string>();
    for (const run of Array.isArray(week?.runs) ? week.runs : []) {
      const date = plannedDayDate(run.day, weekMonday);
      if (!date) continue;
      const ymd = toLocalYmd(date);
      if (planNamesGym(`${run.dist ?? ''} ${run.notes ?? ''}`)) gymDates.add(ymd);
      if (planned.has(ymd)) continue;
      const day: OsPlannedDay = { dist: run.dist, notes: run.notes };
      if (run.long) day.long = true;
      if (run.coachTip) day.coachTip = run.coachTip;
      planned.set(ymd, day);
    }
    const monday = toLocalYmd(weekMonday);
    const item: OsPlanWeek = {
      num,
      days: WEEK_DAYS.map((day, i) => {
        const date = addDaysYmd(monday, i);
        return { date, day, planned: planned.get(date) ?? null, gym: null, ...(gymDates.has(date) ? { planGym: true } : {}), entries: [] };
      }),
    };
    if (week?.miles) item.miles = week.miles;
    if (week?.phase) item.phase = week.phase;
    const band = goalBand(week?.miles);
    if (band) {
      item.goalMin = band.min;
      item.goalMid = band.mid;
    }
    if (week?.raceWeek) item.raceWeek = true;
    out.push(item);
  }
  return { past: out.filter((w) => w.num < weekNum), later: out.filter((w) => w.num > weekNum) };
}

/** The weeks of history in the ladder of an athlete with no plan, and the fewest weeks before today for an athlete with a plan. */
const LADDER_NO_PLAN_WEEKS = 24;
const LADDER_MIN_PAST_WEEKS = OS_VIEW.loadWeeks;

/** The weeks of the plan for the ladder: the planned miles of each day. A day with two rows has the miles of the longer row. */
function ladderPlanWeeks(plan: PlanRecord | null): LadderPlanWeek[] {
  const weeks = plan?.weeksData;
  if (!plan || !Array.isArray(weeks) || weeks.length === 0) return [];
  const planStart = getPlanWeek1Monday(plan.raceDate, weeks.length);
  if (isNaN(planStart.getTime())) return [];
  return weeks.map((week, i) => {
    const weekMonday = addDaysCalendar(planStart, i * 7);
    const planned: Record<string, number> = {};
    for (const run of Array.isArray(week?.runs) ? week.runs : []) {
      const date = plannedDayDate(run.day, weekMonday);
      const miles = plannedMidMiles(run.dist);
      if (!date || miles === null) continue;
      const ymd = toLocalYmd(date);
      planned[ymd] = Math.max(planned[ymd] ?? 0, miles);
    }
    const race = !!week?.raceWeek;
    return {
      weekStart: toLocalYmd(weekMonday),
      num: i + 1,
      ...(race ? { race } : {}),
      ...(!race && typeof week?.phase === 'string' && week.phase.includes('Taper') ? { taper: true } : {}),
      planned,
    };
  });
}

/** The Monday of the first week of the ladder. */
function ladderStart(monday: string, plan: LadderPlanWeek[]): string {
  if (plan.length === 0) return addDaysYmd(monday, -7 * (LADDER_NO_PLAN_WEEKS - 1));
  const floor = addDaysYmd(monday, -7 * (LADDER_MIN_PAST_WEEKS - 1));
  const first = plan[0].weekStart;
  // A plan that starts later than the floor gets the weeks before it, so the chart is not empty in week 1.
  const start = first < floor ? first : floor;
  const oldest = addDaysYmd(monday, -7 * MAX_PAST_WEEKS);
  return start < oldest ? oldest : start;
}

/** Only what a day of a past week shows: the title, the miles and the time of a session. */
function slimEntry(e: TrainingEntry): TrainingEntry {
  return {
    id: e.id,
    date: e.date,
    kind: e.kind,
    title: e.title,
    sources: e.sources,
    ...(typeof e.durationSec === 'number' ? { durationSec: e.durationSec } : {}),
    ...(typeof e.distanceMi === 'number' ? { distanceMi: e.distanceMi } : {}),
  };
}

/** Dates near today on which the plan names the gym. For the coach context of the linked plan. */
export function planGymDates(plan: PlanRecord | null, today: string): string[] {
  try {
    return [...planView(plan, today).gymDates];
  } catch {
    return [];
  }
}

/** All that the /app/os page shows. Holds no token. */
export async function loadOsSnapshot(clientToday?: unknown, options?: { form?: boolean | 'coach' }): Promise<OsSnapshot> {
  // The page shows the running form data as a short summary. The coach chat ('coach') reads it as text.
  // The notes of the day use neither. The read starts now and runs beside the other reads.
  const formRead = options?.form === false || options?.form === 'coach' ? null : soft<OsFormSummary | null>(() => loadFormSummary(), null);
  const formBriefRead = options?.form === 'coach' ? soft(() => loadFormBrief(), '') : null;
  const [gymStateRaw, upcoming, stravaState, storedNotes, chat, intentsRaw] = await Promise.all([
    soft<GymSyncState>(() => getGymState(), EMPTY_GYM_STATE),
    soft<GymUpcoming | null>(() => getGymUpcoming(), null),
    soft<OsStravaState>(() => getOsStravaState(), {}),
    soft<TodayNotes | null>(() => getStoredNotes(), null),
    soft<OsChatMessage[]>(() => getOsChat(), []),
    // No choices read: a class is then planned only with a place in StreamFit.
    soft<GymIntents>(() => getGymIntents(), {}),
  ]);
  const gymState = gymStateRaw ?? EMPTY_GYM_STATE;

  const actor = currentActor();
  const timeZone =
    actor.kind === 'user'
      ? (validZone(actor.timeZone) ?? 'UTC')
      : (validZone(ownerEnv('OS_TIME_ZONE')) ?? validZone(gymState.timeZone) ?? validZone(ownerEnv('GARMIN_TIME_ZONE')) ?? 'UTC');
  const today = todayIn(timeZone, clientToday);
  const monday = mondayOf(today);
  const sunday = addDaysYmd(monday, 6);
  const loadFrom = addDaysYmd(monday, -7 * (OS_VIEW.loadWeeks - 1));

  const gymLevel = parseGymLevel(ownerEnv('STREAMFIT_LEVEL') || undefined);
  const [sources, recoveryRaw, trainingRaw] = await Promise.all([
    readSources(loadFrom, sunday, true),
    soft<RecoverySnapshot>(() => loadRecoverySnapshot(today), NO_RECOVERY),
    // The load model reads a longer range of the log than the page, in parallel with the page reads.
    soft<LoadSnapshot | null>(() => loadTrainingSnapshot(today, gymLevel, loadLogEntries), null),
  ]);
  const training = trainingRaw && typeof trainingRaw === 'object' ? trainingRaw : null;
  const recovery: RecoverySnapshot =
    recoveryRaw && typeof recoveryRaw === 'object'
      ? { ...recoveryRaw, recent: Array.isArray(recoveryRaw.recent) ? recoveryRaw.recent : [] }
      : NO_RECOVERY;
  const all = await soft(() => entriesFrom(sources, loadFrom, sunday), []);
  const entriesFromYmd = addDaysYmd(today, -(OS_VIEW.entryDays - 1));
  const entries = all.filter((e) => e.date >= entriesFromYmd && e.date <= today);

  const { info, planned, gymDates } = await soft(() => planView(sources.plan, today), {
    info: null,
    planned: new Map<string, OsPlannedDay>(),
    gymDates: new Set<string>(),
  });

  const upcomingByDate = new Map<string, GymClass>();
  for (const c of upcoming?.classes ?? []) if (c && !upcomingByDate.has(c.date)) upcomingByDate.set(c.date, c);

  // Only the choices for the dates near today are used and sent to the page.
  const gymIntent = cleanGymIntents(intentsRaw, today);

  const week: OsWeekDay[] = WEEK_DAYS.map((day, i) => {
    const date = addDaysYmd(monday, i);
    // The schedule shows what is programmed. A past day shows what was done.
    const gym = date >= today ? upcomingByDate.get(date) ?? null : null;
    return {
      date,
      day,
      planned: planned.get(date) ?? null,
      gym,
      // A class on the schedule is a session to come only when its state is 'planned'.
      ...(gym ? { gymPlan: classPlan(gym, gymIntent[date]) } : {}),
      ...(gymDates.has(date) ? { planGym: true } : {}),
      entries: all.filter((e) => e.date === date),
    };
  });

  const other = await soft(() => otherPlanWeeks(sources.plan, today), { past: [], later: [] });
  // The later weeks of the plan. A class that is on the schedule already shows on its day.
  const planWeeks = other.later.map((w) => ({
    ...w,
    days: w.days.map((d) => {
      const gym = upcomingByDate.get(d.date) ?? null;
      return gym ? { ...d, gym, gymPlan: classPlan(gym, gymIntent[d.date]) } : d;
    }),
  }));
  // The past weeks of the plan, with the sessions of the log. The log before the load range is a second read.
  const oldest = other.past[0]?.days[0]?.date;
  const lastPastDay = other.past.at(-1)?.days.at(-1)?.date;
  const beforeLoad = addDaysYmd(loadFrom, -1);
  // The read stops at the last past day of the plan. It is tolerant: one failed source does not empty the other sources.
  const olderTo = lastPastDay && lastPastDay < beforeLoad ? lastPastDay : beforeLoad;
  // The ladder of the Trends tab needs the runs from its first week, also for an athlete with no plan.
  const ladderPlan = await soft(() => ladderPlanWeeks(sources.plan), []);
  const ladderFrom = ladderStart(monday, ladderPlan);
  const olderFrom = oldest && oldest < ladderFrom ? oldest : ladderFrom;
  const olderEnd = ladderFrom < loadFrom ? beforeLoad : olderTo;
  // A plan that ended before the ladder starts: two reads, not one read of all the months between them.
  const ranges: [string, string][] =
    oldest && lastPastDay && lastPastDay < addDaysYmd(ladderFrom, -1)
      ? [[oldest, olderTo], ...(ladderFrom < loadFrom ? [[ladderFrom, beforeLoad] as [string, string]] : [])]
      : olderFrom < loadFrom
        ? [[olderFrom, olderEnd]]
        : [];
  const older: TrainingEntry[] = (
    await Promise.all(
      ranges.map(async ([from, to]) => {
        const olderSources = await readSources(from, to, true);
        return soft(() => entriesFrom(olderSources, from, to), []);
      }),
    )
  ).flat();
  const pastLog = [...all, ...older];
  const pastWeeks = other.past.map((w) => ({
    ...w,
    days: w.days.map((d) => ({ ...d, entries: pastLog.filter((e) => e.date === d.date).map(slimEntry) })),
  }));

  // The gym days that fit the run plan: the current week and the later weeks with a class on the schedule.
  // The setup answers of a user: the gym days drive the gym-day rule, also for a user with a plan.
  const setup = actor.kind === 'user' ? await soft(() => getOnboard(), {} as Awaited<ReturnType<typeof getOnboard>>) : null;
  const gymDays = setup?.gym?.mode === 'days' && setup.gym.days.length ? setup.gym.days : undefined;
  // The race of the plan, for the coach prompts.
  const raceRef = sources.plan?.raceRef;
  const raceFacts = raceRef && RACE_REF_RE.test(raceRef) ? await soft(() => raceFactsOf(raceRef), null) : null;
  const raceBrief = raceRef && raceFacts ? await soft(async () => raceBlock(raceFacts, raceRef), '') : '';

  const picks = await soft(
    async () =>
      gymPicks(
        [{ days: week, phase: info?.weekPhase, raceWeek: info?.weekRace }, ...planWeeks.map((w) => ({ days: w.days, phase: w.phase, raceWeek: w.raceWeek }))],
        { today, intents: gymIntent, level: gymLevel, raceDate: info?.raceDate, before: pastWeeks.at(-1)?.days, lowToday: lowDayReason(recovery, training), gymDays },
      ),
    {},
  );

  // A user with no plan has the week goal of the onboarding, for the week it was set for.
  const onboard = actor.kind === 'user' && !info ? setup : null;
  const planOffer = onboard
    ? {
        ...(planDistance(onboard.goal) ? { distance: planDistance(onboard.goal) as string } : {}),
        ...(onboard.goal?.distance === 'Ultra' && onboard.goal.ultraMiles ? { ultraMiles: onboard.goal.ultraMiles } : {}),
      }
    : undefined;
  // The race length: the linked course when it agrees with the plan, then the plan, then the goal of the setup.
  const planMiles = sources.plan ? planRaceMiles(sources.plan) : undefined;
  const goalMiles = onboard?.goal?.distance === 'Ultra' && onboard.goal.ultraMiles ? onboard.goal.ultraMiles : planRaceMiles({ distance: planOffer?.distance });
  const courseMiles = raceFacts && raceFacts.distance > 0 && (!planMiles || Math.abs(raceFacts.distance - planMiles) <= 0.15 * planMiles) ? raceFacts.distance : undefined;
  const ladder = await soft<OsLadder | null>(
    async () => buildLadder({ entries: pastLog, today, from: ladderFrom, planWeeks: ladderPlan, raceMiles: courseMiles ?? planMiles ?? (sources.plan ? undefined : goalMiles) }),
    null,
  );
  const userPlan = actor.kind === 'user' && sources.plan?.ownerUserId === actor.userId ? sources.plan : null;
  const planProfile = userPlan ? profileOf(userPlan) : undefined;
  const weekGoalMiles = onboard?.weekGoal?.weekStart === monday ? onboard.weekGoal.miles : undefined;

  const form = formRead ? await formRead : null;
  const formBrief = formBriefRead ? await formBriefRead : '';

  const attendedToday = all.find((e) => e.date === today && e.kind === 'gym' && e.gym)?.gym;
  const gymToday = attendedToday ?? upcomingByDate.get(today) ?? null;

  // 'saved': the token that the bookmark stored. It is used before the env values.
  const authSource = await soft(() => streamfitAuthSource(), null);
  const configured = authSource ? ('token' as const) : null;
  // Only the old email sign-in values are set: Connections explains why that sign-in cannot work.
  const signInOnly = !configured && (await soft(() => streamfitSignInOnly(), false));
  const channel = await soft(() => streamfitChannelId() !== null, false);
  const stravaSource =
    stravaState?.source ??
    (actor.kind === 'user' ? 'user' : sources.plan?.stravaRefreshToken ? 'plan' : ownerEnv('STRAVA_REFRESH_TOKEN') ? 'env' : null);

  // The schedule rows come first: the newest class with a movement gives its record.
  const lifts = await soft(() => liftRecords([...(upcoming?.classes ?? []), ...sources.gym]), []);

  const base: Omit<OsSnapshot, 'notes'> = {
    today,
    timeZone,
    gymLevel,
    plan: info,
    plannedToday: planned.get(today) ?? null,
    plannedYesterday: planned.get(addDaysYmd(today, -1)) ?? null,
    plannedTomorrow: planned.get(addDaysYmd(today, 1)) ?? null,
    gymToday,
    // A class in today's log is done, whatever the owner's choice says.
    gymTodayPlan: gymToday ? (attendedToday ? 'done' : classPlan(gymToday, gymIntent[today])) : null,
    gymIntent,
    gymPlanDates: [...gymDates].sort(),
    ...(Object.keys(picks).length ? { gymPicks: picks } : {}),
    ...(actor.kind === 'user' ? { account: 'user' as const } : {}),
    ...(gymDays ? { gymDays } : {}),
    ...(raceBrief ? { raceBrief } : {}),
    ...(formBrief ? { formBrief } : {}),
    ...(planOffer ? { planOffer } : {}),
    ...(planProfile ? { planProfile } : {}),
    ...(weekGoalMiles ? { weekGoalMiles } : {}),
    week,
    ...(planWeeks.length ? { planWeeks } : {}),
    ...(pastWeeks.length ? { pastWeeks } : {}),
    ...(ladder && ladder.weeks.length ? { ladder } : {}),
    ...(form ? { form } : {}),
    ...(sources.strengthRecord ? { strengthId: sources.strengthRecord.id } : {}),
    load: weeklyLoad(all, today),
    entries,
    links: sources.links,
    recovery,
    // On the snapshot before the rule notes are made: the notes read it.
    training,
    ...(lifts.length ? { lifts } : {}),
    chat: Array.isArray(chat) ? chat : [],
    status: {
      hasStore: hasStore(),
      aiEnabled: !!process.env.GEMINI_API_KEY,
      gym: {
        configured,
        ...(authSource === 'saved' ? { saved: true } : {}),
        ...(signInOnly ? { signInOnly: true } : {}),
        ...(gymState.tokenExpiresAt ? { tokenExpiresAt: gymState.tokenExpiresAt } : {}),
        channel,
        lastSyncAt: gymState.lastSyncAt,
        stored: gymState.stored ?? 0,
        totalCount: gymState.totalCount,
        pendingDetails: gymState.pendingDetails ?? 0,
        backfillDone: gymState.backfill?.done === true,
        upcomingAt: upcoming?.fetchedAt,
        lastError: gymState.lastError,
      },
      strava: {
        source: stravaSource,
        lastSyncAt: stravaState?.lastSyncAt,
        lastError: stravaState?.lastError,
      },
    },
  };

  // The card is never empty: the rule notes need no AI. The stored coach notes show only while their inputs are the same.
  const rules = await soft<TodayNotes>(() => rulesNotes(base), {
    date: today,
    generatedAt: new Date().toISOString(),
    signature: await soft(() => notesSignature(base), today),
    headline: 'Train as planned today.',
    source: 'rules',
  });
  const notes =
    storedNotes && storedNotes.source === 'ai' && storedNotes.date === today && storedNotes.signature === rules.signature
      ? storedNotes
      : rules;

  return { ...base, notes };
}
