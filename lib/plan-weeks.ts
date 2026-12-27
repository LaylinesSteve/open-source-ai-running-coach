import type { PlanWeek } from '@/lib/plan-generator';
import type { LoggedRun } from '@/lib/store';
import { plannedMiles } from '@/lib/merge-runs';
import { countsTowardRunningVolume } from '@/lib/strava';
import { addDaysCalendar, formatPlanDayLabel, getPlanWeek1Monday, plannedDayDate, toLocalYmd } from '@/lib/training-week-calendar';

type PlanRun = PlanWeek['runs'][number];

/** A copy of the plan's weeks taken before something rewrote them, so a bad change can be undone. */
export interface WeeksSnapshot {
  at: string;
  reason: string;
  weeksData: PlanWeek[];
  coachSummary?: string;
}

const WEEKS_HISTORY_LIMIT = 5;

export function withWeeksSnapshot(history: WeeksSnapshot[] | undefined, snapshot: WeeksSnapshot): WeeksSnapshot[] {
  return [...(history ?? []), snapshot].slice(-WEEKS_HISTORY_LIMIT);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function formatMiles(n: number): string {
  return `${round1(n)} mi`;
}

/** Day labels are dated like "Sat 5/8"; true when a week has a day on the race date. */
function hasRaceDay(week: PlanWeek, raceDate: string): boolean {
  const [, m, d] = raceDate.split('-').map(Number);
  const md = new RegExp(`(^|\\D)${m}/${d}(\\D|$)`);
  return week.runs.some((r) => md.test(r.day));
}

/**
 * Decide how a revision reply applies to the current plan. A reply that ends on race week (or keeps the
 * plan's length) is the whole plan. Anything shorter is only the weeks the model changed: merge those into
 * the current plan by date range, then week number, instead of letting two weeks replace twenty-four.
 */
export function reconcileRevisedWeeks(
  current: PlanWeek[],
  revised: PlanWeek[],
  raceDate: string
): { weeks: PlanWeek[]; partial: boolean } {
  if (revised.length === 0) throw new Error('AI did not return any weeks');
  const last = revised[revised.length - 1];
  if (revised.length === current.length || last.raceWeek || hasRaceDay(last, raceDate)) {
    return { weeks: revised, partial: false };
  }

  const merged = current.map((w) => ({ ...w }));
  let replaced = 0;
  for (const r of revised) {
    let i = merged.findIndex((w) => r.range && w.range === r.range);
    if (i < 0) i = merged.findIndex((w) => w.num === r.num);
    if (i < 0 || merged[i].raceWeek) continue;
    merged[i] = { ...r, num: merged[i].num, raceWeek: false };
    replaced++;
  }
  if (replaced === 0) {
    throw new Error('The coach returned an incomplete plan, so nothing was changed. Try asking again.');
  }
  return { weeks: merged, partial: true };
}

/** Monday of each week, keyed by week index, for a plan of this length ending on the race date. */
function weekMondays(weeks: PlanWeek[], raceDate: string): string[] {
  const start = getPlanWeek1Monday(raceDate, weeks.length);
  return weeks.map((w, i) => toLocalYmd(addDaysCalendar(start, i * 7)));
}

/** Number of plan weeks that ended (Sunday) before today. Those weeks are history. */
export function pastWeekCount(weeks: PlanWeek[], raceDate: string, today: string): number {
  const start = getPlanWeek1Monday(raceDate, weeks.length);
  return weeks.filter((w, i) => toLocalYmd(addDaysCalendar(start, i * 7 + 6)) < today).length;
}

/**
 * The coach never rewrites a week that has already ended: every week whose Sunday is before today is put
 * back exactly as it was, matched by its dates so this also holds when a revision changes the plan's length.
 */
export function lockPastWeeks(
  current: PlanWeek[],
  revised: PlanWeek[],
  raceDate: string,
  today: string
): { weeks: PlanWeek[]; restored: number[] } {
  const currentByMonday = new Map(weekMondays(current, raceDate).map((m, i) => [m, current[i]]));
  const revisedMondays = weekMondays(revised, raceDate);
  const restored: number[] = [];
  const weeks = revised.map((w, i) => {
    const sunday = toLocalYmd(addDaysCalendar(new Date(revisedMondays[i] + 'T12:00:00'), 6));
    const before = currentByMonday.get(revisedMondays[i]);
    if (sunday >= today || !before) return w;
    if (JSON.stringify({ ...before, num: w.num }) !== JSON.stringify(w)) restored.push(w.num);
    return { ...before, num: w.num, raceWeek: w.raceWeek };
  });
  return { weeks, restored };
}

/**
 * Share of the week's mileage goal that the long run may hold. One third for every coach-made plan. An athlete
 * who runs 3 days or fewer cannot meet one third (the longest of 3 runs is at least a third), so the share is larger.
 */
export function longRunShare(runDays?: number | null): { share: number; words: string } {
  if (runDays != null && runDays <= 1) return { share: 1, words: 'all' };
  if (runDays === 2) return { share: 2 / 3, words: 'two thirds' };
  if (runDays === 3) return { share: 1 / 2, words: 'one half' };
  return { share: 1 / 3, words: 'one third' };
}

/** Longest long run for a week's mileage goal. `runDays` is the athlete's run days a week, when the profile has them. */
export function longRunCap(goalMi: number, runDays?: number | null): number {
  return Math.round(goalMi * longRunShare(runDays).share);
}

const WORKOUT_WORDS =
  'effort|pace|paced|rhythm|tempo|intensity|speed|fuel|fueling|fuelling|nutrition|hydration|simulation|rehearsal|practice|strategy|plan|terrain|course|conditions|vert|shoes|kit|gear|specific|like|start|breakfast';
/** A race distance used as an effort: "5K effort", "5K–10K pace", "10K race pace". */
const DISTANCE_AS_EFFORT =
  /\d+(?:\.\d+)?\s?k\b(?:\s*(?:\/|-|–|to|or)\s*\d+(?:\.\d+)?\s?k\b)*[\s-]+(?:goal[\s-]+)?(?:race[\s-]+)?(?:effort|pace|paced|rhythm|tempo|intensity|speed)\b/gi;
/** A rep length: "5 × 1K", "1K reps". */
const REP_LENGTH = /[x×]\s*\d+(?:\.\d+)?\s?k\b|\b\d+(?:\.\d+)?\s?k\s+(?:reps?|repeats?|intervals?|jog|float|recover(?:y|ies))\b/gi;
/** "race" or "marathon" as part of a workout: "race fueling", "race-day nutrition", "marathon-pace", "the race's terrain". */
const RACE_AS_WORKOUT = new RegExp(
  `\\b(?:race|marathon)(?:[’']s)?[\\s-]+(?:(?:day|week|morning|goal|target|race)[\\s-]+)*(?:${WORKOUT_WORDS})\\b`,
  'gi'
);
/** Words about a race on another day: "pre-race", "like race day", "last long run before the race". */
const AROUND_A_RACE =
  /\b(?:pre|post)[\s-]?race\b|\b(?:before|after|until|till|to)\s+(?:(?:the|your|goal)\s+)*race\b|\brace[\s-]+(?:day|week|morning)\b/gi;

/**
 * A race on the schedule is its own long effort, so its week is exempt from the long-run cap. Race notes are
 * often just the event name ("John Dick Memorial 50K", "NK50k", "Time to Paddy Half Marathon"), so look for a
 * race distance as well as the word "race". Workout wording is taken out first: "Tempo: 60 min marathon effort",
 * "6 × 800 m at 5K effort" and "practice race fueling" are workouts, not races.
 */
export function isRaceRun(run: PlanRun): boolean {
  const n = run.notes ?? '';
  // The prompts ask for "Race:" at the start of a race row; the template plan writes "Race day".
  if (/^\s*race(?:\s+day)?\s*(?::|\s[-–—]\s|$)/i.test(n)) return true;
  const rest = n
    .replace(DISTANCE_AS_EFFORT, ' ')
    .replace(REP_LENGTH, ' ')
    .replace(RACE_AS_WORKOUT, ' ')
    .replace(AROUND_A_RACE, ' ');
  return /\brace\b/i.test(rest) || /\d+(\.\d+)?\s?k\b/i.test(rest) || /\bmarathon\b/i.test(rest);
}

const BACK_TO_BACK_NOTE = 'Back-to-back long run: easy pace on tired legs';
const BACK_TO_BACK_TIP = 'Second day of the back-to-back. Keep it easy, fuel like race day, and practice running on tired legs.';

/** Shortest long run that gets a back-to-back partner in an ultra week. */
const BACK_TO_BACK_MIN_LONG_MI = 8;
/** Weekday runs are never cut below this when miles move to the back-to-back day. */
const WEEKDAY_FLOOR_MI = 3;

/**
 * Applies the long-run rules to the weeks a coach just wrote. The weekly total never changes.
 * - The long run is at most one third of the week's mileage goal (more when `runDays` is 3 or fewer: see longRunShare).
 * - Ultras: the day after the long run is a back-to-back long run of at least half the long run. It takes the
 *   miles cut from the long run first, then miles from the biggest weekday runs (never below 3 mi).
 * - Miles that are still left over go to the other running days, smallest first, never past the cap.
 * Race week and weeks with a race are exempt. Weeks that start on or before `after` (YYYY-MM-DD) are left
 * alone, so history and the current week stay as they are.
 * With `keepRestDays` (a plan change that the athlete asked for), a day at 0 mi stays at 0 mi: the back-to-back run
 * is not put on it. Without this, "leave Saturday at 0, I am traveling" got a back-to-back run on that Saturday.
 */
export function enforceLongRunRules(
  weeks: PlanWeek[],
  raceDate: string,
  opts: { ultra: boolean; after?: string; runDays?: number | null; keepRestDays?: boolean }
): { weeks: PlanWeek[]; changed: number[] } {
  const mondays = weekMondays(weeks, raceDate);
  const changed: number[] = [];
  const out = weeks.map((week, wi) => {
    if (week.raceWeek || (opts.after && mondays[wi] <= opts.after)) return week;
    const goal = plannedMiles(week.miles);
    if (!goal || week.runs.some(isRaceRun)) return week;
    // A week with a day that the athlete set by hand stays as it is: a rule must not move miles to or from that day.
    if (week.runs.some((r) => r.manual)) return week;
    const miles = week.runs.map((r) => plannedMiles(r.dist) ?? 0);
    // A week with more run days than the profile asks for goes by the days it has, so the larger share never applies to it.
    const runDays = opts.runDays != null ? Math.max(opts.runDays, miles.filter((m) => m > 0).length) : undefined;
    const cap = longRunCap(goal, runDays);
    const li = miles.indexOf(Math.max(...miles));
    if (li < 0) return week;

    const longMi = Math.min(miles[li], cap);
    const nextIsRest = opts.keepRestDays === true && li + 1 < miles.length && miles[li + 1] === 0;
    const b2b = opts.ultra && li + 1 < miles.length && longMi >= BACK_TO_BACK_MIN_LONG_MI && !nextIsRest ? li + 1 : -1;
    const b2bMi = b2b < 0 ? 0 : Math.max(miles[b2b], Math.round(longMi * 0.5));
    if (miles[li] <= cap && (b2b < 0 || b2bMi === miles[b2b])) return week;

    // Positive: miles to place on other days. Negative: miles the back-to-back still needs from weekdays.
    let pool = round1(miles[li] - longMi - (b2b < 0 ? 0 : b2bMi - miles[b2b]));
    miles[li] = longMi;
    if (b2b >= 0) miles[b2b] = b2bMi;
    const others = miles.map((m, i) => i).filter((i) => i !== li && i !== b2b && miles[i] > 0);

    while (pool < 0) {
      const from = others.filter((i) => miles[i] > WEEKDAY_FLOOR_MI).sort((a, b) => miles[b] - miles[a])[0];
      if (from === undefined) break;
      const take = round1(Math.min(-pool, 1, miles[from] - WEEKDAY_FLOOR_MI));
      miles[from] = round1(miles[from] - take);
      pool = round1(pool + take);
    }
    if (pool < 0 && b2b >= 0) miles[b2b] = round1(miles[b2b] + pool); // weekdays ran out: a shorter back-to-back
    while (pool > 0) {
      const to = others.filter((i) => miles[i] < cap).sort((a, b) => miles[a] - miles[b])[0];
      if (to === undefined) break;
      const add = round1(Math.min(pool, 1, cap - miles[to]));
      miles[to] = round1(miles[to] + add);
      pool = round1(pool - add);
    }
    if (pool > 0) miles[li] = round1(miles[li] + pool); // whatever could not move stays on the long run

    const runs = week.runs.map((r, i) => {
      const before = plannedMiles(r.dist) ?? 0;
      if (miles[i] === before) return r;
      if (i === b2b && before === 0) {
        const keep = r.notes && !/^rest\b/i.test(r.notes.trim()) ? `${r.notes} + ` : '';
        return { ...r, dist: formatMiles(miles[i]), notes: `${keep}${BACK_TO_BACK_NOTE}`, long: true, coachTip: BACK_TO_BACK_TIP };
      }
      return { ...r, dist: formatMiles(miles[i]) };
    });
    changed.push(week.num);
    return { ...week, runs, longRun: formatMiles(miles[li]) };
  });
  return { weeks: out, changed };
}

/** Largest miles of one day that the direct edit accepts. */
export const MAX_DAY_MILES = 100;

export interface DayMilesChange {
  weeks: PlanWeek[];
  weekNum: number;
  /** The day label, for example "Sat 1/2". */
  day: string;
  beforeMi: number;
  afterMi: number;
}

/**
 * The athlete sets the miles of one day by hand. Only that day changes. The week's goal moves by the same miles,
 * so the rest of the week keeps its runs. A day that is over, and a race, cannot be changed.
 * Throws an Error with a message for the athlete when the change is not possible.
 */
export function setPlanDayMiles(weeks: PlanWeek[], raceDate: string, date: string, miles: number, today: string): DayMilesChange {
  const asDate = new Date(`${date}T12:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(asDate.getTime()) || toLocalYmd(asDate) !== date) throw new Error('The date is not valid.');
  if (!Number.isFinite(miles) || miles < 0 || miles > MAX_DAY_MILES) throw new Error(`Miles must be from 0 to ${MAX_DAY_MILES}.`);
  if (date < today) throw new Error('A day that is over cannot be changed.');
  const afterMi = round1(miles);
  const mondays = weekMondays(weeks, raceDate);
  const wi = mondays.findIndex((m) => date >= m && date <= toLocalYmd(addDaysCalendar(new Date(`${m}T12:00:00`), 6)));
  if (wi < 0) throw new Error('That day is not in the plan.');
  const week = weeks[wi];
  const weekMonday = new Date(`${mondays[wi]}T12:00:00`);
  const dates = week.runs.map((r) => {
    const d = plannedDayDate(r.day, weekMonday);
    return d ? toLocalYmd(d) : '';
  });
  const ri = dates.indexOf(date);
  const row = ri >= 0 ? week.runs[ri] : undefined;
  // Only a row that is marked as a race. The wider isRaceRun test also matches workouts such as "last 5K at goal pace".
  if (row && /^\s*race(?:\s+day)?\s*(?::|\s[-–—]\s|$)/i.test(row.notes ?? '')) throw new Error('A race cannot be changed here. Ask your coach to change it.');
  if (date === raceDate) throw new Error('Race day cannot be changed here.');
  const beforeMi = row ? plannedMiles(row.dist) ?? 0 : 0;
  const day = row?.day ?? formatPlanDayLabel(new Date(`${date}T12:00:00`));

  let next: PlanRun;
  if (afterMi === 0) {
    next = { day, dist: '0 mi', notes: 'Rest', long: false, coachTip: '', manual: true };
  } else {
    const wasRest = !row || beforeMi === 0 || !row.notes.trim() || /^rest\b/i.test(row.notes.trim());
    next = row && !wasRest ? { ...row, dist: formatMiles(afterMi), manual: true } : { day, dist: formatMiles(afterMi), notes: 'Easy run', long: false, coachTip: '', manual: true };
  }
  const runs = week.runs.slice();
  if (ri >= 0) runs[ri] = next;
  else {
    // The week has no row for this day: the new row goes in date order.
    const at = dates.findIndex((d) => d > date);
    runs.splice(at < 0 ? runs.length : at, 0, next);
  }

  const goal = plannedMiles(week.miles);
  const changedWeek: PlanWeek = { ...week, runs };
  if (goal != null) changedWeek.miles = formatMiles(Math.max(0, goal + afterMi - beforeMi));
  if (!week.raceWeek && plannedMiles(week.longRun) != null) {
    changedWeek.longRun = formatMiles(Math.max(...runs.map((r) => plannedMiles(r.dist) ?? 0), 0));
  }
  return { weeks: weeks.map((w, i) => (i === wi ? changedWeek : w)), weekNum: week.num, day, beforeMi, afterMi };
}

/**
 * A coach reply has no "manual" marks. A day that the athlete set by hand keeps its mark when the reply keeps its miles.
 * When the reply changes the miles (the athlete asked the coach to change that day), the mark goes.
 * Days are matched by their dated label ("Sat 1/2"), so this holds when the plan changes its length.
 */
export function carryManualMarks(current: PlanWeek[], revised: PlanWeek[]): PlanWeek[] {
  const set = new Map<string, number>();
  for (const w of current) for (const r of w.runs) if (r.manual) set.set(r.day.trim().toLowerCase(), plannedMiles(r.dist) ?? 0);
  if (set.size === 0) return revised;
  return revised.map((w) => ({
    ...w,
    runs: w.runs.map((r) => {
      const mi = set.get(r.day.trim().toLowerCase());
      return mi !== undefined && mi === (plannedMiles(r.dist) ?? 0) ? { ...r, manual: true } : r;
    }),
  }));
}

/** One day that a proposed plan change gives new miles or new notes. */
export interface PlanDayDiff {
  weekNum: number;
  /** The dated label, for example "Sat 1/2". */
  day: string;
  /** "" when the current plan has no row for the day. */
  before: string;
  /** "" when the proposal removes the row. */
  after: string;
  /** The new notes, only when the notes change. */
  notes?: string;
  /** The athlete set this day by hand in the current plan. */
  manual?: boolean;
  /** The proposal has no row for this day. 'weekNum' is then the week number of the current plan. */
  removed?: boolean;
}

export interface PlanDiff {
  days: PlanDayDiff[];
  /** Weeks whose mileage goal changes. */
  goals: { weekNum: number; before: string; after: string }[];
  weeksBefore: number;
  weeksAfter: number;
  /** Changed days that are not in 'days' (the list has a limit). */
  more: number;
  /** The proposal differs from the plan in text that the lists do not show (a coach tip, a phase name). */
  otherChanges: boolean;
}

const PLAN_DIFF_MAX_DAYS = 80;

/** A row with no session: "", "Rest", "0 mi", "—". */
function isRestText(dist: string): boolean {
  const t = dist.trim();
  return t === '' || /^(rest\b|off\b|[-–—]+$)/i.test(t) || plannedMiles(t) === 0;
}

/**
 * What a proposed plan changes, for the athlete to read before the plan is saved. Days are matched by their dated
 * label, so the result holds when the plan changes its length. Both plans must have dated labels.
 */
export function diffPlanWeeks(current: PlanWeek[], proposed: PlanWeek[]): PlanDiff {
  const key = (day: string) => day.trim().toLowerCase();
  const text = (r: PlanRun) => `${r.dist}`.trim();
  const before = new Map<string, { run: PlanRun; week: PlanWeek }>();
  for (const w of current) for (const r of w.runs) if (!before.has(key(r.day))) before.set(key(r.day), { run: r, week: w });
  const seen = new Set<string>();
  const days: PlanDayDiff[] = [];
  const goals: PlanDiff['goals'] = [];
  for (const w of proposed) {
    let oldWeek: PlanWeek | undefined;
    for (const r of w.runs) {
      const k = key(r.day);
      if (seen.has(k)) continue;
      seen.add(k);
      const old = before.get(k);
      oldWeek ??= old?.week;
      // The text is compared too: "45 min", "10 km" and "3–4 mi" are not one miles number.
      const milesChange =
        !old ||
        (plannedMiles(old.run.dist) ?? 0) !== (plannedMiles(r.dist) ?? 0) ||
        // "Rest" and "0 mi" are the same day.
        (text(old.run).toLowerCase() !== text(r).toLowerCase() && !(isRestText(old.run.dist) && isRestText(r.dist)));
      const notesChange = !!old && (old.run.notes.trim() !== r.notes.trim() || Boolean(old.run.long) !== Boolean(r.long));
      if (!milesChange && !notesChange) continue;
      // A new row with no miles is not a change that the athlete must read.
      if (!old && isRestText(r.dist)) continue;
      days.push({
        weekNum: w.num,
        day: r.day,
        before: old ? text(old.run) : '',
        after: text(r),
        ...(notesChange || !old ? { notes: r.notes.trim() } : {}),
        ...(old?.run.manual ? { manual: true } : {}),
      });
    }
    if (oldWeek && (plannedMiles(oldWeek.miles) ?? -1) !== (plannedMiles(w.miles) ?? -1)) {
      goals.push({ weekNum: w.num, before: oldWeek.miles, after: w.miles });
    }
  }
  // Rows of the current plan that the proposal does not have.
  for (const [k, { run, week }] of before) {
    if (seen.has(k) || isRestText(run.dist)) continue;
    days.push({ weekNum: week.num, day: run.day, before: text(run), after: '', removed: true, ...(run.manual ? { manual: true } : {}) });
  }
  // The "manual" marks are not a change of the plan, so they are not in this compare.
  const plain = (weeks: PlanWeek[]) => JSON.stringify(weeks.map((w) => ({ ...w, runs: w.runs.map((r) => ({ ...r, long: Boolean(r.long), coachTip: r.coachTip ?? '', manual: undefined })) })));
  return {
    days: days.slice(0, PLAN_DIFF_MAX_DAYS),
    goals,
    weeksBefore: current.length,
    weeksAfter: proposed.length,
    more: Math.max(0, days.length - PLAN_DIFF_MAX_DAYS),
    otherChanges: days.length === 0 && goals.length === 0 && current.length === proposed.length && plain(current) !== plain(proposed),
  };
}

/** A short mark of a weeks array: it changes when any week changes. For "is this proposal still for this plan?". */
export function weeksStamp(weeks: PlanWeek[]): string {
  const s = JSON.stringify(weeks);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${s.length}:${h >>> 0}`;
}

/** Checks a weeks array sent from outside (restore endpoint) before it replaces the plan. */
export function parseWeeksPayload(raw: unknown, maxWeeks: number): PlanWeek[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > maxWeeks) {
    throw new Error(`weeksData must be an array of 1-${maxWeeks} weeks`);
  }
  return raw.map((w, i) => {
    const week = w as Record<string, unknown>;
    if (Number(week.num) !== i + 1) throw new Error(`Week ${i + 1} has num ${String(week.num)}; weeks must run 1..N`);
    if (!Array.isArray(week.runs)) throw new Error(`Week ${i + 1} has no runs array`);
    return {
      num: i + 1,
      range: String(week.range ?? ''),
      miles: String(week.miles ?? ''),
      phase: String(week.phase ?? ''),
      longRun: String(week.longRun ?? ''),
      raceWeek: i === raw.length - 1,
      runs: (week.runs as Record<string, unknown>[]).map((r) => ({
        day: String(r.day ?? ''),
        dist: String(r.dist ?? ''),
        notes: String(r.notes ?? ''),
        long: Boolean(r.long),
        coachTip: typeof r.coachTip === 'string' ? r.coachTip : '',
        ...(r.manual === true ? { manual: true } : {}),
      })),
    };
  });
}

export interface RebalanceDay {
  index: number;
  run: PlanRun;
  date: string;
  /** done: the day is over, or already has an activity logged today. open: still to come. */
  status: 'done' | 'open';
  /** The athlete set this day by hand and it is still to come: it is not an open day, and its miles count as fixed. */
  pinned?: boolean;
  logged: LoggedRun[];
}

export interface WeekRebalanceState {
  goalMi: number;
  loggedMi: number;
  /** Running miles the open days must add up to so the week still hits its goal. */
  targetMi: number;
  plannedOpenMi: number;
  /** Longest single run the open days may hold: the week's own longest planned run. */
  capMi: number;
  days: RebalanceDay[];
  open: RebalanceDay[];
  /** Changes when anything that feeds the rebalance changes, so an unchanged week isn't re-asked. */
  signature: string;
}

/** Where the current week stands against its mileage goal, given what's been logged through today. */
export function weekRebalanceState(
  week: PlanWeek,
  weekMonday: Date,
  today: string,
  runLog: LoggedRun[],
  options?: { runDayNeedsRun?: boolean }
): WeekRebalanceState | null {
  const goalMi = plannedMiles(week.miles);
  if (goalMi == null || goalMi <= 0 || week.raceWeek) return null;

  const monday = toLocalYmd(weekMonday);
  const sunday = toLocalYmd(addDaysCalendar(weekMonday, 6));
  if (today < monday || today > sunday) return null;

  const weekLog = runLog.filter((r) => r.date >= monday && r.date <= sunday && r.date <= today);
  const loggedMi = round1(
    weekLog.filter((r) => countsTowardRunningVolume(r.activityType)).reduce((s, r) => s + r.distanceMi, 0)
  );

  const days: RebalanceDay[] = week.runs.map((run, index) => {
    const d = plannedDayDate(run.day, weekMonday);
    const date = d ? toLocalYmd(d) : '';
    const logged = weekLog.filter((r) => r.date === date);
    // With the option, a gym class this morning does not close a day that still has a planned run.
    const needsRun = options?.runDayNeedsRun === true && (plannedMiles(run.dist) ?? 0) > 0;
    const doneToday = needsRun
      ? logged.some((r) => countsTowardRunningVolume(r.activityType))
      : logged.length > 0;
    const over = !date || date < today || (date === today && doneToday);
    // A day that the athlete set by hand is not given to the coach: its miles are taken from the target.
    if (!over && run.manual) return { index, run, date, status: 'done', pinned: true, logged };
    return { index, run, date, status: over ? 'done' : 'open', logged };
  });
  const pinnedMi = round1(days.filter((d) => d.pinned).reduce((s, d) => s + (plannedMiles(d.run.dist) ?? 0), 0));
  const open = days.filter((d) => d.status === 'open');
  const plannedOpenMi = round1(open.reduce((s, d) => s + (plannedMiles(d.run.dist) ?? 0), 0));
  const capMi = Math.max(...week.runs.map((r) => plannedMiles(r.dist) ?? 0), 0);

  // The plan side is in the signature too: after a plan change the open days can have new miles, so the week is checked again.
  const signature = [
    week.num,
    today,
    loggedMi,
    goalMi,
    open.map((d) => `${d.index}=${plannedMiles(d.run.dist) ?? 0}`).join(','),
    days.filter((d) => d.pinned).map((d) => `${d.index}:${plannedMiles(d.run.dist) ?? 0}`).join(','),
    weekLog.map((r) => `${r.stravaId}:${r.date}:${r.distanceMi}`).sort().join(','),
  ].join('|');

  return { goalMi, loggedMi, targetMi: round1(Math.max(0, goalMi - loggedMi - pinnedMi)), plannedOpenMi, capMi, days, open, signature };
}

/**
 * The current week as it really stands, as prompt text: for each day, the planned miles and the miles that were run.
 * A day before today with no run counts 0. Without this, a plan change adds the planned miles of a missed day to the week.
 * Empty when today is outside the plan, in race week, or the week has no mileage goal.
 */
export function weekSoFarBlock(weeks: PlanWeek[], raceDate: string, today: string, runLog: LoggedRun[]): string {
  const planStart = getPlanWeek1Monday(raceDate, weeks.length);
  if (isNaN(planStart.getTime())) return '';
  const index = weeks.findIndex((_, i) => {
    const monday = toLocalYmd(addDaysCalendar(planStart, i * 7));
    const sunday = toLocalYmd(addDaysCalendar(planStart, i * 7 + 6));
    return today >= monday && today <= sunday;
  });
  if (index < 0) return '';
  const week = weeks[index];
  const state = weekRebalanceState(week, addDaysCalendar(planStart, index * 7), today, runLog, { runDayNeedsRun: true });
  if (!state) return '';

  const ranMi = (d: RebalanceDay) =>
    round1(d.logged.filter((r) => countsTowardRunningVolume(r.activityType)).reduce((sum, r) => sum + r.distanceMi, 0));
  const lines = state.days.map((d) => {
    const planned = `planned ${formatMiles(plannedMiles(d.run.dist) ?? 0)}`;
    if (d.status === 'open') return `- ${d.run.day}${d.date === today ? ' (today, not run yet)' : ''}: ${planned}`;
    if (d.pinned) return `- ${d.run.day}: ${planned}, set by the athlete by hand: keep these miles`;
    const ran = ranMi(d);
    const missed = ran === 0 && (plannedMiles(d.run.dist) ?? 0) > 0;
    return `- ${d.run.day}: ${planned}, ${ran > 0 ? `ran ${formatMiles(ran)}` : missed ? 'MISSED, ran 0 mi' : 'ran 0 mi'}`;
  });
  const pinnedMi = state.days.filter((d) => d.pinned).reduce((sum, d) => sum + (plannedMiles(d.run.dist) ?? 0), 0);
  const realTotal = round1(state.loggedMi + state.plannedOpenMi + pinnedMi);
  const gap = Math.abs(realTotal - state.goalMi) >= 0.5;

  return `THIS WEEK SO FAR (week ${week.num}, goal ${formatMiles(state.goalMi)}). Today is ${today}.
${lines.join('\n')}
Run so far this week: ${formatMiles(state.loggedMi)}. Planned for the days left: ${formatMiles(state.plannedOpenMi)}. The week as it stands ends at ${formatMiles(realTotal)}${gap ? `, not ${formatMiles(state.goalMi)}` : ''}.
Rules for this week:
- A day before today is over. Do not change it. Its planned miles count only when they were run: a MISSED run adds 0 mi.
- Count the week from the miles that were run plus the days left. Never say the week reaches a total that needs miles that were not run.
- To keep the goal of ${formatMiles(state.goalMi)}, the days left must total ${formatMiles(state.targetMi)}, with no run above ${formatMiles(state.capMi)}. If that is too much to add safely, lower the week's "miles" to the real total and give the real total in coachSummary.`;
}

/** Whether the open days already add up to what the week still needs. */
export function weekAlreadyBalanced(state: WeekRebalanceState): boolean {
  return Math.abs(state.targetMi - state.plannedOpenMi) < 0.5;
}

/**
 * Applies the coach's new remaining days to the week, then enforces the numbers the model can get wrong:
 * no run over the cap, and running miles on the open days summing to the target (as far as the cap allows).
 * Done days are never touched.
 */
export function applyRebalancedDays(
  week: PlanWeek,
  state: WeekRebalanceState,
  proposed: PlanRun[]
): PlanWeek {
  if (proposed.length !== state.open.length) {
    throw new Error(`Coach returned ${proposed.length} days for ${state.open.length} remaining days`);
  }
  const cap = state.capMi;
  const miles = proposed.map((p) => Math.min(cap, Math.max(0, Math.round((plannedMiles(p.dist) ?? 0) * 2) / 2)));

  // Close the gap on days the coach made running days, biggest first, then put any 0.1-mile remainder on one of them.
  let order = miles.map((m, i) => i).filter((i) => miles[i] > 0);
  if (order.length === 0) order = state.open.map((d, i) => i).filter((i) => (plannedMiles(state.open[i].run.dist) ?? 0) > 0);
  order.sort((a, b) => miles[b] - miles[a]);
  let diff = round1(state.targetMi - miles.reduce((s, m) => s + m, 0));
  for (const i of order) {
    if (Math.abs(diff) < 0.05) break;
    const next = round1(Math.min(cap, Math.max(0, miles[i] + diff)));
    diff = round1(diff - (next - miles[i]));
    miles[i] = next;
  }

  const runs = week.runs.map((r) => ({ ...r }));
  state.open.forEach((day, i) => {
    const p = proposed[i];
    runs[day.index] = {
      day: day.run.day,
      dist: formatMiles(miles[i]),
      notes: p.notes?.trim() || day.run.notes,
      long: Boolean(p.long),
      coachTip: p.coachTip?.trim() || day.run.coachTip,
    };
  });
  return { ...week, runs };
}
