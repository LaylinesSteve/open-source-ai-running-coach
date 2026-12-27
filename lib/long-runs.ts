/**
 * The long-run ladder: for each week, the longest run and the best two days in a row, in the log and in the plan.
 * Pure functions: no store and no network.
 */
import type { OsLadder, OsLadderWeek, TrainingEntry } from '@/lib/os-types';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Two parts of one run: the second part starts less than this time after the end of the first part. */
const JOIN_GAP_MS = 30 * 60 * 1000;
/** The same run from two devices: the start times are this near, and the miles differ by less than DUPLICATE_SHARE. */
const DUPLICATE_START_MS = 5 * 60 * 1000;
const DUPLICATE_SHARE = 0.05;
/** A run longer than this is a bad record (a drive saved as a run). */
const MAX_RUN_MI = 350;

function addDays(ymd: string, days: number): string {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  return Number.isFinite(ms) ? new Date(ms + days * DAY_MS).toISOString().slice(0, 10) : ymd;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * The planned miles of a day: "8 mi" gives 8, "8–10 mi" gives 9 (the middle of the range), "20-mile long run" gives 20.
 * null for a day that the plan gives by time, in km, or as rest.
 */
export function plannedMidMiles(dist: unknown): number | null {
  if (typeof dist !== 'string') return null;
  // A row with parts ("2 mi easy + 14 mi + 2 mi easy") is the sum of its parts. "5 x 1 mi" is 5.
  let miles = 0;
  for (const part of dist.split(/\+|\bthen\b/i)) {
    const m = /(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(?:(?:-|–|—|to)\s*(\d+(?:\.\d+)?)\s*)?-?\s*(?:mi|miles?)\b/i.exec(part);
    if (!m) continue;
    const low = Number(m[2]);
    const high = m[3] ? Number(m[3]) : low;
    miles += (m[1] ? Number(m[1]) : 1) * (high >= low ? (low + high) / 2 : low);
  }
  return Number.isFinite(miles) && miles > 0 && miles <= MAX_RUN_MI ? miles : null;
}

/** One run after the rules: the day it started on and its miles. */
export interface LongRun {
  date: string;
  mi: number;
}

interface Part {
  date: string;
  mi: number;
  start: number | null;
  end: number | null;
}

/**
 * The runs of the log, with two rules:
 * - the same run from two devices counts one time;
 * - the parts of a run that was saved as two or more activities (a watch stop at an aid station) are one run.
 * A run with no start time is not joined and not dropped.
 */
export function longRuns(entries: TrainingEntry[]): LongRun[] {
  const parts: Part[] = [];
  for (const e of entries) {
    if (!e || e.kind !== 'run') continue;
    const mi = typeof e.distanceMi === 'number' && Number.isFinite(e.distanceMi) ? e.distanceMi : 0;
    if (mi <= 0 || mi > MAX_RUN_MI || !/^\d{4}-\d{2}-\d{2}$/.test(e.date ?? '')) continue;
    const startMs = e.startAt ? Date.parse(e.startAt) : NaN;
    const start = Number.isFinite(startMs) ? startMs : null;
    // The time from the start to the end, with the stops. The moving time is the fallback.
    const span = e.strava?.elapsedSec ?? e.durationSec ?? 0;
    parts.push({ date: e.date, mi, start, end: start !== null && span > 0 ? start + span * 1000 : start });
  }
  const timed = parts.filter((p) => p.start !== null).sort((a, b) => (a.start as number) - (b.start as number));
  const out: Part[] = parts.filter((p) => p.start === null);
  let last: Part | null = null;
  for (const p of timed) {
    if (last && last.start !== null && last.end !== null && p.start !== null) {
      const sameStart = Math.abs(p.start - last.start) <= DUPLICATE_START_MS;
      const sameMiles = Math.abs(p.mi - last.mi) <= DUPLICATE_SHARE * Math.max(p.mi, last.mi);
      // An activity that starts in the time of the run before it is a copy of that run from a second device.
      // The run keeps the larger miles. Its end does not move, so a device that was left on does not take in a later run.
      if (p.start < last.end || (sameStart && sameMiles)) {
        if (p.mi > last.mi) last.mi = p.mi;
        continue;
      }
      const gap = p.start - last.end;
      if (gap >= 0 && gap < JOIN_GAP_MS) {
        last.mi += p.mi;
        last.end = Math.max(last.end, p.end ?? p.start);
        continue;
      }
    }
    last = { ...p };
    out.push(last);
  }
  return out.map((p) => ({ date: p.date, mi: p.mi }));
}

/** One week of the plan for the ladder. */
export interface LadderPlanWeek {
  /** The Monday, YYYY-MM-DD. */
  weekStart: string;
  num: number;
  race?: boolean;
  taper?: boolean;
  /** The planned miles of each day that the plan gives in miles. */
  planned: Record<string, number>;
}

export interface LadderInput {
  entries: TrainingEntry[];
  today: string;
  /** The Monday of the first week of the chart. */
  from: string;
  /** The weeks of the plan, in order. */
  planWeeks?: LadderPlanWeek[];
  raceMiles?: number;
}

/** Most weeks in one ladder: a plan of 52 weeks and the weeks before it. */
const MAX_LADDER_WEEKS = 80;

/** The two days in a row with the most miles, where one of them is the given day. */
function bestPair(total: (date: string) => number, date: string): number {
  return total(date) + Math.max(total(addDays(date, -1)), total(addDays(date, 1)));
}

/** The day of the longest run of a week and its two-day miles. With two days of the same miles, the day with more two-day miles. */
function longest(days: [string, number][], longMi: number, total: (date: string) => number): { date: string; pair: number } {
  let date = '';
  let pair = 0;
  if (longMi <= 0) return { date, pair };
  for (const [d, mi] of days) {
    if (mi < longMi - 0.05) continue;
    const p = bestPair(total, d);
    if (!date || p > pair) {
      date = d;
      pair = p;
    }
  }
  return { date, pair };
}

export function buildLadder(input: LadderInput): OsLadder {
  const { today } = input;
  const runs = longRuns(input.entries).filter((r) => r.date <= today);
  const dayTotal = new Map<string, number>();
  for (const r of runs) dayTotal.set(r.date, (dayTotal.get(r.date) ?? 0) + r.mi);
  const ranOn = (date: string) => dayTotal.get(date) ?? 0;

  const plannedAll = new Map<string, number>();
  // Not the days of the race week: the race is not the second day of a long-run weekend.
  for (const w of input.planWeeks ?? []) if (!w.race) for (const [date, mi] of Object.entries(w.planned)) plannedAll.set(date, mi);
  const plannedOn = (date: string) => plannedAll.get(date) ?? 0;
  const planByStart = new Map((input.planWeeks ?? []).map((w) => [w.weekStart, w]));

  const lastPlan = input.planWeeks?.at(-1)?.weekStart;
  const thisMonday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const until = lastPlan && lastPlan > thisMonday ? lastPlan : thisMonday;
  const raceMiles = typeof input.raceMiles === 'number' && input.raceMiles > 0 ? round1(input.raceMiles) : undefined;

  const weeks: OsLadderWeek[] = [];
  for (let start = input.from; start <= until && weeks.length < MAX_LADDER_WEEKS; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const inWeek = runs.filter((r) => r.date >= start && r.date <= end);
    const longMi = Math.max(0, ...inWeek.map((r) => r.mi));
    // Two days with the same longest run: the day with the better two days is the long-run day.
    const { date: longDate, pair } = longest(inWeek.map((r) => [r.date, r.mi]), longMi, ranOn);
    const week: OsLadderWeek = { weekStart: start, longMi: round1(longMi), pairMi: longDate ? round1(Math.max(longMi, pair)) : 0 };
    if (longDate) week.longDate = longDate;

    const plan = planByStart.get(start);
    if (plan) {
      week.num = plan.num;
      if (plan.race) week.race = true;
      if (plan.taper) week.taper = true;
      const rows = Object.entries(plan.planned);
      const planLong = Math.max(0, ...rows.map(([, mi]) => mi));
      const { date: planDate, pair: planPair } = longest(rows, planLong, plannedOn);
      if (plan.race && raceMiles) {
        // The race is the top rung. Its plan row is often the name of the distance, not miles.
        week.planLongMi = raceMiles;
      } else if (planDate) {
        week.planLongMi = round1(planLong);
        week.planPairMi = round1(Math.max(planLong, planPair));
      }
    }
    weeks.push(week);
  }
  return { ...(raceMiles ? { raceMiles } : {}), weeks };
}
