/**
 * Fitness to race day: the load model, run forward over the plan.
 *
 * The load model has no race target. This file answers one question: if the athlete runs the planned
 * miles of each week from now to race day, where do fitness and form go?
 * Pure functions only (long-runs.ts is pure too), so a client component can import it.
 * All numbers are estimates from the athlete's own recent load per mile.
 */
import { LOAD, type LoadSnapshot, type LoadWeek } from './load-types';
import { plannedMidMiles } from './long-runs';
import type { OsPlanInfo, OsPlanWeek, OsWeekDay, WeekLoad } from './os-types';

/** The load per mile and the other training come from this many full weeks before the current week. */
export const PATH_WEEKS = 6;
/** Fewer weeks with run miles than this: no projection. */
export const PATH_MIN_RUN_WEEKS = 3;
/** A race further away than this is not projected. */
export const PATH_MAX_DAYS = 730;

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const KM_TO_MI = 0.621371;

export type FitnessPathStatus =
  /** No plan, or the plan has no valid race date. */
  | 'no-plan'
  /** The race date is before today. */
  | 'race-past'
  /** The race is today: nothing is left to project. */
  | 'race-today'
  /** The load model has too little history. */
  | 'warmup'
  /** Fewer than PATH_MIN_RUN_WEEKS of the last PATH_WEEKS full weeks have run miles. */
  | 'few-run-weeks'
  | 'ok';

/** One day of the projection. The first day is today, with the real numbers of the model. */
export interface PathDay {
  date: string;
  /** Fitness at the end of the day, one decimal. On race day: the fitness of race morning. */
  fitness: number;
  /** Fatigue at the end of the day, one decimal. On race day: the fatigue of race morning. */
  fatigue: number;
  /** Form of the day: fitness minus fatigue at the end of the day before, one decimal. */
  form: number;
  /** The load the projection gives the day (run and other training), rounded. 0 on today and on race day. */
  load: number;
}

export interface FitnessPath {
  status: FitnessPathStatus;
  raceDate?: string;
  /** Days from today to race day. Negative when the race is past. */
  daysToRace?: number;
  /** Weeks with run miles among the last PATH_WEEKS full weeks. */
  runWeeks: number;
  /** Load of one run mile, two decimals. Set when runWeeks is PATH_MIN_RUN_WEEKS or more. */
  loadPerMile?: number;
  /** Weekly load of all training that is not a run, the average of the same weeks, rounded. */
  otherWeekLoad?: number;
  /** Run miles the projection adds from today to the day before the race, one decimal. */
  plannedMiles?: number;
  /** Weeks from now to race day for which the plan gave no miles. The projection has no run load there. */
  weeksNoGoal?: number;
  /** Today first, race day last. Empty unless status is 'ok'. */
  series: PathDay[];
  todayFitness?: number;
  todayForm?: number;
  /** Fitness and form of race morning: the race itself adds no load. */
  raceFitness?: number;
  raceForm?: number;
  /** The highest fitness of the series and its first date. It can be today. */
  peakFitness?: number;
  peakDate?: string;
  /** raceFitness minus todayFitness, one decimal. */
  fitnessChange?: number;
}

export interface FitnessPathInput {
  training: LoadSnapshot | null | undefined;
  plan: OsPlanInfo | null | undefined;
  /** Monday to Sunday of the current week. */
  week: OsWeekDay[] | undefined;
  /** The plan weeks after the current week. */
  planWeeks: OsPlanWeek[] | undefined;
  /** The weekly run miles of the page snapshot. */
  load: WeekLoad[] | undefined;
  today: string;
}

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function utcMs(ymd: string): number {
  return Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));
}

/** True for a real calendar date in the form YYYY-MM-DD. */
export function isYmd(value: unknown): value is string {
  if (typeof value !== 'string' || !YMD_RE.test(value)) return false;
  return new Date(utcMs(value)).toISOString().slice(0, 10) === value;
}

export function addDays(ymd: string, days: number): string {
  return new Date(utcMs(ymd) + days * 86400000).toISOString().slice(0, 10);
}

/** Whole days from a to b. Positive when b is later. */
export function daysBetween(a: string, b: string): number {
  return Math.round((utcMs(b) - utcMs(a)) / 86400000);
}

/** The Monday of the week of the date. */
export function mondayOfYmd(ymd: string): string {
  const dow = new Date(utcMs(ymd)).getUTCDay();
  return addDays(ymd, -((dow + 6) % 7));
}

/** One part of a day text in km, K or metres: "10K", "6-8 km", "8 x 400m". Not a pace ("at 10K pace"). */
const METRIC_PART =
  /(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(?:(?:-|–|—|to)\s*(\d+(?:\.\d+)?)\s*)?-?\s*(km|kms|k|kilomet(?:er|re)s?|m|met(?:er|re)s?)\b(?!\s*(?:race\s+)?(?:pace|effort))/i;
/** A text that is only a number or a range, with no unit: the plan means miles. */
const BARE_NUMBER = /^\s*(\d+(?:\.\d+)?)(?:\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?))?\s*$/;
const REST_RE = /\b(?:rest|off)\b/i;

/**
 * The miles of a planned day text. Miles come from plannedMidMiles: "6 mi" gives 6, "6-8 mi" gives 7,
 * "2 mi easy + 14 mi + 2 mi easy" gives 18, "5 x 1 mi" gives 5. Then km, K and metres: "10K" gives 6.2.
 * "Rest" (a text with no number) gives 0.
 * null when the text has a number that is not a distance ("45 min", "1:30 run"), so the caller can ignore it.
 */
export function plannedMiles(dist: unknown): number | null {
  if (typeof dist !== 'string' || !/\d/.test(dist)) return 0;
  const mi = plannedMidMiles(dist);
  if (mi !== null) return mi;

  let miles = 0;
  for (const part of dist.split(/\+|\bthen\b/i)) {
    const m = METRIC_PART.exec(part);
    if (!m) continue;
    const low = Number(m[2]);
    const high = m[3] ? Number(m[3]) : low;
    const mid = (m[1] ? Number(m[1]) : 1) * (high >= low ? (low + high) / 2 : low);
    miles += /^m/i.test(m[4]) ? mid / 1609.344 : mid * KM_TO_MI;
  }
  if (Number.isFinite(miles) && miles > 0) return miles;

  const bare = BARE_NUMBER.exec(dist);
  if (!bare) return null;
  const low = Number(bare[1]);
  const high = bare[2] ? Number(bare[2]) : low;
  return high >= low ? (low + high) / 2 : low;
}

/** True for a planned day text that is a rest day: empty, or "Rest" / "Off" with no readable miles. */
export function isRestText(dist: unknown): boolean {
  if (typeof dist !== 'string') return false;
  if (!/[a-z0-9]/i.test(dist)) return true;
  return REST_RE.test(dist) && !((plannedMiles(dist) ?? 0) > 0);
}

export interface RunRate {
  /** Weeks with run miles among the weeks read. */
  runWeeks: number;
  /** Load of one run mile. 0 when no week has run miles. */
  loadPerMile: number;
  /** Weekly load of the training that is not a run. */
  otherWeekLoad: number;
}

/**
 * The athlete's load per run mile and weekly load of other training, from the last PATH_WEEKS full weeks.
 * The run miles come from the page's weekly list, matched by the Monday of the week.
 * A week with no byKind split counts all its load as run load.
 */
export function runRate(weeks: LoadWeek[] | undefined, load: WeekLoad[] | undefined, today: string): RunRate {
  const thisMonday = mondayOfYmd(today);
  const miles = new Map<string, number>();
  for (const w of load ?? []) if (w && typeof w.weekStart === 'string') miles.set(w.weekStart, Math.max(0, num(w.runMi)));
  const full = (weeks ?? [])
    .filter((w) => w && isYmd(w.weekStart) && w.weekStart < thisMonday)
    .sort((a, b) => (a.weekStart < b.weekStart ? -1 : 1))
    .slice(-PATH_WEEKS);

  let runLoad = 0;
  let runMi = 0;
  let other = 0;
  let runWeeks = 0;
  for (const w of full) {
    const total = Math.max(0, num(w.load));
    const split = w.byKind && typeof w.byKind === 'object';
    const mi = miles.get(w.weekStart) ?? 0;
    const run = split ? Math.max(0, num(w.byKind.run)) : mi > 0 ? total : 0;
    other += Math.max(0, total - run);
    if (mi > 0) {
      runWeeks += 1;
      runMi += mi;
      runLoad += run;
    }
  }
  return {
    runWeeks,
    loadPerMile: runMi > 0 ? runLoad / runMi : 0,
    otherWeekLoad: full.length ? other / full.length : 0,
  };
}

/**
 * Spreads the miles of a week over its open days. `weights` are the planned miles of the days.
 * With no weight on an open day, the miles go evenly over the `even` days (the open days that are not rest days).
 * With no day to take them, they are dropped.
 */
function spread(
  miles: number,
  dates: string[],
  weights: number[],
  open: boolean[],
  even: boolean[],
  out: Map<string, number>
): number {
  if (!(miles > 0)) return 0;
  const all = dates.map((_, i) => i);
  const sum = all.reduce((s, i) => s + (open[i] ? weights[i] : 0), 0);
  const idx = all.filter((i) => (sum > 0 ? open[i] && weights[i] > 0 : even[i]));
  if (!idx.length) return 0;
  for (const i of idx) out.set(dates[i], miles * (sum > 0 ? weights[i] / sum : 1 / idx.length));
  return miles;
}

/**
 * The planned miles of each date, and which dates are rest days.
 * In a week that has plan rows, a day with no row is a rest day too.
 */
function dayWeights(days: OsWeekDay[] | undefined, dates: string[]): { weights: number[]; rest: boolean[] } {
  const byDate = new Map<string, number>();
  const restDates = new Set<string>();
  const rows = (days ?? []).filter((d) => d && typeof d.date === 'string');
  const anyRow = rows.some((d) => d.planned);
  for (const d of rows) {
    byDate.set(d.date, Math.max(0, plannedMiles(d.planned?.dist) ?? 0));
    if (d.planned ? isRestText(d.planned.dist) : anyRow) restDates.add(d.date);
  }
  return { weights: dates.map((date) => byDate.get(date) ?? 0), rest: dates.map((date) => restDates.has(date)) };
}

/**
 * The run miles the plan gives each day from today to the day before the race.
 * The current week gets the middle of its goal minus the miles already run, and not more than the planned
 * miles of its open days. Today is an open day only when no run is logged today.
 * In the race week only the days before the race are open. When their planned miles are readable the week
 * uses their sum, because the goal of a race week can include the race. When they are not (days given by
 * time), the week uses the lower of its goal and the miles of the week before, times the share of the week
 * that is open and not a rest day. A rest day and the race day never get miles.
 */
export function planMilesByDay(input: {
  plan: OsPlanInfo;
  week: OsWeekDay[] | undefined;
  planWeeks: OsPlanWeek[] | undefined;
  load: WeekLoad[] | undefined;
  today: string;
  /** True when a run is already logged today. */
  ranToday: boolean;
}): { byDay: Map<string, number>; miles: number; weeksNoGoal: number } {
  const { plan, today } = input;
  const raceDate = plan.raceDate;
  const byDay = new Map<string, number>();
  let total = 0;
  let weeksNoGoal = 0;
  const thisMonday = mondayOfYmd(today);
  const raceMonday = mondayOfYmd(raceDate);
  const later = new Map<string, OsPlanWeek>();
  for (const w of input.planWeeks ?? []) {
    const first = w?.days?.[0]?.date;
    if (isYmd(first)) later.set(mondayOfYmd(first), w);
  }

  let prevMiles: number | undefined;
  for (let monday = thisMonday; monday <= raceMonday; monday = addDays(monday, 7)) {
    const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    const current = monday === thisMonday;
    const raceWeek = monday === raceMonday;
    const w = current ? undefined : later.get(monday);
    const { weights, rest } = dayWeights(current ? input.week : w?.days, dates);
    const open = dates.map((date) => date < raceDate && (current ? date > today || (date === today && !input.ranToday) : true));
    const openSum = weights.reduce((s, x, i) => s + (open[i] ? x : 0), 0);
    const goal = current ? plan.weekGoalMid : w?.goalMid;
    const hasGoal = typeof goal === 'number' && Number.isFinite(goal) && goal >= 0;
    const runnable = open.map((o, i) => o && !rest[i]);
    const runDays = runnable.filter(Boolean).length;
    const row = (input.load ?? []).find((l) => l && l.weekStart === monday);
    const done = current ? Math.max(0, num(row?.runMi)) : 0;

    let miles: number;
    if (raceWeek && openSum > 0) {
      miles = openSum;
    } else if (raceWeek) {
      // A race week with no readable miles on the days before the race (days given by time).
      // The goal can include the race.
      if (hasGoal) {
        // The week before: its plan miles, or for the current week the miles that were run.
        const before = current ? num((input.load ?? []).find((l) => l && l.weekStart === addDays(monday, -7))?.runMi) : prevMiles;
        const base = before !== undefined && before > 0 ? Math.min(goal as number, before) : (goal as number);
        miles = Math.min(Math.max(0, base - done), (base * runDays) / 7);
      } else {
        miles = 0;
        weeksNoGoal += 1;
      }
    } else if (current) {
      // With no goal number, the planned days of the week stand in for it.
      const weekGoal = hasGoal ? (goal as number) : weights.reduce((s, x) => s + x, 0);
      // Miles missed earlier in the week are not made up: the rest of the week has at most its own planned share.
      const weekSum = weights.reduce((s, x) => s + x, 0);
      const cap = weekSum > 0 ? openSum : (weekGoal * open.filter(Boolean).length) / 7;
      miles = Math.min(Math.max(0, weekGoal - done), cap);
      if (!hasGoal && !(weekGoal > 0)) weeksNoGoal += 1;
    } else if (hasGoal) {
      miles = goal as number;
    } else {
      miles = weights.reduce((s, x, i) => s + (open[i] ? x : 0), 0);
      if (!(miles > 0)) weeksNoGoal += 1;
    }
    // With no planned miles on the open days, the miles go evenly over the days that are not rest days.
    // A week that is not the race week and has only rest days open keeps its miles on those days.
    const even = runDays > 0 || raceWeek ? runnable : open;
    total += spread(miles, dates, weights, open, even, byDay);
    if (!raceWeek) prevMiles = current ? (hasGoal ? (goal as number) : undefined) : miles;
  }
  return { byDay, miles: total, weeksNoGoal };
}

/**
 * The same weighted averages as the load model, run forward from the end of today.
 * `extraToday` is load that is still to come today: it moves today's end values before the first step.
 * `loadOf` gives the load of a day. The last day is race day: it has the values of race morning and no load.
 */
export function projectForward(
  start: { fitness: number; fatigue: number; form: number },
  today: string,
  raceDate: string,
  loadOf: (date: string) => number,
  extraToday = 0
): PathDay[] {
  if (!isYmd(today) || !isYmd(raceDate) || raceDate <= today) return [];
  const kFitness = 1 - Math.exp(-1 / LOAD.fitnessDays);
  const kFatigue = 1 - Math.exp(-1 / LOAD.fatigueDays);
  const extra = Math.max(0, num(extraToday));
  let fitness = num(start.fitness) + extra * kFitness;
  let fatigue = num(start.fatigue) + extra * kFatigue;
  const out: PathDay[] = [{ date: today, fitness: r1(num(start.fitness)), fatigue: r1(num(start.fatigue)), form: r1(num(start.form)), load: 0 }];
  for (let date = addDays(today, 1); date <= raceDate; date = addDays(date, 1)) {
    const form = fitness - fatigue;
    if (date === raceDate) {
      out.push({ date, fitness: r1(fitness), fatigue: r1(fatigue), form: r1(form), load: 0 });
      break;
    }
    const load = Math.max(0, num(loadOf(date)));
    fitness += (load - fitness) * kFitness;
    fatigue += (load - fatigue) * kFatigue;
    out.push({ date, fitness: r1(fitness), fatigue: r1(fatigue), form: r1(form), load: Math.round(load) });
  }
  return out;
}

/** The whole projection for the card. It never throws on missing data: the status says what is missing. */
export function fitnessPath(input: FitnessPathInput): FitnessPath {
  const { training, plan, today } = input;
  const none: FitnessPath = { status: 'no-plan', runWeeks: 0, series: [] };
  if (!plan || !isYmd(plan.raceDate) || !isYmd(today)) return none;

  const raceDate = plan.raceDate;
  const daysToRace = daysBetween(today, raceDate);
  const base = { raceDate, daysToRace, runWeeks: 0, series: [] as PathDay[] };
  if (daysToRace < 0) return { ...base, status: 'race-past' };

  const ready = !!training && training.verdict !== 'warmup' && Number.isFinite(training.form) && Number.isFinite(training.fitness);
  if (!training || !ready) return { ...base, status: 'warmup' };

  const todayFitness = r1(num(training.fitness));
  const todayForm = r1(num(training.form));
  if (daysToRace === 0) return { ...base, status: 'race-today', todayFitness, todayForm };

  const rate = runRate(training.weeks, input.load, today);
  const known = { ...base, runWeeks: rate.runWeeks, todayFitness, todayForm };
  if (rate.runWeeks < PATH_MIN_RUN_WEEKS || !(rate.loadPerMile > 0) || daysToRace > PATH_MAX_DAYS) {
    return { ...known, status: 'few-run-weeks' };
  }

  const todayRow = (input.week ?? []).find((d) => d && d.date === today);
  const ranToday =
    (training.today ?? []).some((s) => s && s.kind === 'run') || (todayRow?.entries ?? []).some((e) => e && e.kind === 'run');
  const planned = planMilesByDay({ plan, week: input.week, planWeeks: input.planWeeks, load: input.load, today, ranToday });
  const otherDay = rate.otherWeekLoad / 7;
  const series = projectForward(
    { fitness: num(training.fitness), fatigue: num(training.fatigue), form: num(training.form) },
    today,
    raceDate,
    (date) => (planned.byDay.get(date) ?? 0) * rate.loadPerMile + otherDay,
    (planned.byDay.get(today) ?? 0) * rate.loadPerMile
  );
  const race = series[series.length - 1];
  let peak = series[0];
  for (const d of series) if (d.fitness > peak.fitness) peak = d;

  return {
    ...known,
    status: 'ok',
    loadPerMile: Math.round(rate.loadPerMile * 100) / 100,
    otherWeekLoad: Math.round(rate.otherWeekLoad),
    plannedMiles: r1(planned.miles),
    weeksNoGoal: planned.weeksNoGoal,
    series,
    raceFitness: race.fitness,
    raceForm: race.form,
    peakFitness: peak.fitness,
    peakDate: peak.date,
    fitnessChange: r1(race.fitness - todayFitness),
  };
}
