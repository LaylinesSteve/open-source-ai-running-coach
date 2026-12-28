/**
 * The rhythm of one year of training, for the "Every day" grid and the "Run rhythm" wave.
 *
 * Pure functions only. Dates are local YYYY-MM-DD strings, and all date maths is in UTC,
 * so the server and the browser give the same result in every time zone.
 */

import { YEAR_DAYS, type OsYear, type YearDay, type YearRun } from './os-trends-types';

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const DAY_MS = 86400000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The day number of a date (days from 1970-01-01). NaN for a text that is not a real date. */
export function dayNum(ymd: unknown): number {
  if (typeof ymd !== 'string') return NaN;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return NaN;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // 2026-02-31 becomes March 3 in Date.UTC: that is not a real date.
  return new Date(ms).toISOString().slice(0, 10) === ymd ? Math.round(ms / DAY_MS) : NaN;
}

export function ymdOf(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(ymd: string, days: number): string {
  const n = dayNum(ymd);
  return Number.isFinite(n) ? ymdOf(n + days) : ymd;
}

/** 0 is Monday, 6 is Sunday. */
function dowOfNum(day: number): number {
  // Day 0 (1970-01-01) was a Thursday.
  return (((day + 3) % 7) + 7) % 7;
}

/** The Monday of the week of a date. */
export function mondayOf(ymd: string): string {
  const n = dayNum(ymd);
  return Number.isFinite(n) ? ymdOf(n - dowOfNum(n)) : ymd;
}

/** "Mar 4" */
export function shortDay(ymd: string): string {
  const month = MONTHS[Number(String(ymd).slice(5, 7)) - 1];
  return Number.isFinite(dayNum(ymd)) && month ? `${month} ${Number(ymd.slice(8, 10))}` : String(ymd ?? '');
}

/** "Tue, Mar 4" */
export function longDay(ymd: string): string {
  const n = dayNum(ymd);
  return Number.isFinite(n) ? `${WEEKDAYS[dowOfNum(n)]}, ${shortDay(ymd)}` : String(ymd ?? '');
}

/** "Mar" for '2026-03' or '2026-03-04'. */
export function monthShort(ym: string): string {
  return MONTHS[Number(String(ym).slice(5, 7)) - 1] ?? '';
}

/** "March" for '2026-03'. */
export function monthLong(ym: string): string {
  return MONTHS_LONG[Number(String(ym).slice(5, 7)) - 1] ?? '';
}

/** True for a date or a month ('2025-12-03', '2025-12') that is not in the year of today. */
function otherYear(ymd: string, today: string): boolean {
  const year = String(ymd ?? '').slice(0, 4);
  return /^\d{4}$/.test(year) && /^\d{4}-/.test(String(today ?? '')) && year !== String(today).slice(0, 4);
}

/** "Mar 4", or "Dec 3, 2025" for a date that is not in the year of today. */
export function shortDayIn(ymd: string, today: string): string {
  return Number.isFinite(dayNum(ymd)) && otherYear(ymd, today) ? `${shortDay(ymd)}, ${ymd.slice(0, 4)}` : shortDay(ymd);
}

/** "Tue, Mar 4", or "Wed, Dec 3, 2025" for a date that is not in the year of today. */
export function longDayIn(ymd: string, today: string): string {
  return Number.isFinite(dayNum(ymd)) && otherYear(ymd, today) ? `${longDay(ymd)}, ${ymd.slice(0, 4)}` : longDay(ymd);
}

/** "March", or "December 2025" for a month that is not in the year of today. */
export function monthLongIn(ym: string, today: string): string {
  const name = monthLong(ym);
  return name && otherYear(ym, today) ? `${name} ${String(ym).slice(0, 4)}` : name;
}

/** "Mar", or "Dec 2025" for a month that is not in the year of today. */
export function monthShortIn(ym: string, today: string): string {
  const name = monthShort(ym);
  return name && otherYear(ym, today) ? `${name} ${String(ym).slice(0, 4)}` : name;
}

/**
 * The label of each month of a list ('2025-12', oldest first). A month name that is in the list for two years
 * gets the year on the one that is not in the year of today: "Dec 2025" ... "Dec".
 */
export function monthLabels(months: string[], today: string): string[] {
  const count = new Map<string, number>();
  for (const m of months) count.set(m.slice(5, 7), (count.get(m.slice(5, 7)) ?? 0) + 1);
  return months.map((m) => ((count.get(m.slice(5, 7)) ?? 0) > 1 ? monthShortIn(m, today) : monthShort(m)));
}

/** "the last year" for a window of about 12 months, "the last 13 months" for a longer or shorter one. */
export function windowWords(days: number): string {
  const months = Math.round(num(days) / 30.44);
  if (months === 12) return 'the last year';
  return months >= 2 ? `the last ${months} months` : `the last ${Math.max(1, Math.round(num(days)))} days`;
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** One decimal, with no ".0": 6.2, 12. */
export function one(n: number): string {
  return String(Math.round(num(n) * 10) / 10);
}

/** "9:41" minutes per mile. '' when the run has no time or no miles. */
export function paceText(sec: number, mi: number): string {
  const s = num(sec);
  const m = num(mi);
  if (s <= 0 || m <= 0) return '';
  const per = Math.round(s / m);
  return `${Math.floor(per / 60)}:${String(per % 60).padStart(2, '0')}`;
}

/** The first and last day number of the window. The window ends today and never starts after it. */
function windowOf(year: OsYear | undefined, today: string): { first: number; last: number } | null {
  const last = Number.isFinite(dayNum(today)) ? dayNum(today) : dayNum(year?.to);
  if (!Number.isFinite(last)) return null;
  const from = dayNum(year?.from);
  const first = Number.isFinite(from) && from <= last ? from : last - (YEAR_DAYS - 1);
  return { first, last };
}

// ---------------------------------------------------------------------------
// Days: levels, streaks, totals and the grid
// ---------------------------------------------------------------------------

export type DayLevel = 0 | 1 | 2 | 3 | 4;

/** The days of the list that are real and have training, one per date, oldest first. Not after today. */
export function activeDays(year: OsYear | undefined, today: string): YearDay[] {
  const win = windowOf(year, today);
  const list = Array.isArray(year?.days) ? year.days : [];
  const byDate = new Map<string, YearDay>();
  for (const d of list) {
    const n = dayNum(d?.date);
    if (!Number.isFinite(n) || (win && n > win.last)) continue;
    const min = Math.max(0, Math.round(num(d.min)));
    const runMi = num(d.runMi) > 0 ? num(d.runMi) : undefined;
    if (min <= 0 && !runMi) continue;
    const was = byDate.get(d.date);
    // Two rows of one date add up.
    const sumMi = (was?.runMi ?? 0) + (runMi ?? 0);
    byDate.set(d.date, { date: d.date, min: (was?.min ?? 0) + min, ...(sumMi > 0 ? { runMi: Math.round(sumMi * 10) / 10 } : {}) });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * The three limits between the four levels of a training day: the quartiles of the athlete's own days with minutes.
 * null with no such day.
 */
export function levelCuts(days: YearDay[]): [number, number, number] | null {
  const mins = days.map((d) => num(d.min)).filter((m) => m > 0).sort((a, b) => a - b);
  if (!mins.length) return null;
  const q = (p: number) => {
    const at = (mins.length - 1) * p;
    const lo = Math.floor(at);
    const hi = Math.ceil(at);
    return mins[lo] + (mins[hi] - mins[lo]) * (at - lo);
  };
  return [q(0.25), q(0.5), q(0.75)];
}

/** 0 for no minutes. 1 to 4 by quartile: 4 is a day in the athlete's top quarter. */
export function levelOf(min: number, cuts: [number, number, number] | null): DayLevel {
  const m = num(min);
  if (m <= 0) return 0;
  if (!cuts) return 1;
  return m >= cuts[2] ? 4 : m >= cuts[1] ? 3 : m >= cuts[0] ? 2 : 1;
}

export type Streak = { days: number; from: string; to: string };

/**
 * The longest row of days with training, and the row that is still open
 * (it ends today, or yesterday when today has no training yet). A tie goes to the newest row.
 */
export function streaks(days: YearDay[], today: string): { longest: Streak | null; current: Streak | null } {
  const nums = [...new Set(days.map((d) => dayNum(d.date)).filter((n) => Number.isFinite(n)))].sort((a, b) => a - b);
  let longest: Streak | null = null;
  let last: Streak | null = null;
  let start = 0;
  for (let i = 0; i < nums.length; i++) {
    if (i > 0 && nums[i] !== nums[i - 1] + 1) start = i;
    const row = { days: i - start + 1, from: ymdOf(nums[start]), to: ymdOf(nums[i]) };
    if (!longest || row.days >= longest.days) longest = row;
    last = row;
  }
  const t = dayNum(today);
  const open = last && Number.isFinite(t) && (dayNum(last.to) === t || dayNum(last.to) === t - 1) ? last : null;
  return { longest, current: open };
}

/** How many week columns the grid has. */
export const GRID_WEEKS = 53;

/**
 * The days the grid draws: from the Monday of the first of its `weeks` Monday weeks to today.
 * The data window can be longer than the grid, or start after that Monday: the later of the two is the first day.
 */
function gridWindow(year: OsYear | undefined, today: string, weeks: number = GRID_WEEKS): { first: number; last: number; firstMonday: number } | null {
  const win = windowOf(year, today);
  if (!win || weeks < 1) return null;
  const firstMonday = win.last - dowOfNum(win.last) - (weeks - 1) * 7;
  return { first: Math.max(win.first, firstMonday), last: win.last, firstMonday };
}

/** The days with training that the grid draws, oldest first. */
export function gridDays(year: OsYear | undefined, today: string, weeks: number = GRID_WEEKS): YearDay[] {
  const win = gridWindow(year, today, weeks);
  if (!win) return [];
  return activeDays(year, today).filter((d) => dayNum(d.date) >= win.first && dayNum(d.date) <= win.last);
}

export type DayTotals = {
  activeDays: number;
  /** Days the grid draws, today included. */
  windowDays: number;
  totalMin: number;
  biggest: YearDay | null;
  longest: Streak | null;
  current: Streak | null;
};

/** The numbers above the grid. They count the days the grid draws, not the whole data window. */
export function dayTotals(year: OsYear | undefined, today: string, weeks: number = GRID_WEEKS): DayTotals {
  const days = gridDays(year, today, weeks);
  const win = gridWindow(year, today, weeks);
  const biggest = days.reduce<YearDay | null>((best, d) => (d.min > 0 && d.min >= (best?.min ?? 0) ? d : best), null);
  return {
    activeDays: days.length,
    windowDays: win ? win.last - win.first + 1 : 0,
    totalMin: days.reduce((sum, d) => sum + d.min, 0),
    biggest,
    ...streaks(days, today),
  };
}

export type GridDay = {
  date: string;
  /** 0 on a day with no training. */
  min: number;
  runMi?: number;
  level: DayLevel;
  /** False for a day after today or before the first day of the window: the grid shows a blank there. */
  inWindow: boolean;
};

export type GridWeek = {
  /** The Monday. */
  weekStart: string;
  /** Monday to Sunday, always 7. */
  days: GridDay[];
  /** "Mar" on the first column of a month, for the label above. "Dec 2025" when the grid has December of two years. */
  monthLabel?: string;
};

/** The grid of the last `weeks` Monday weeks. The last column is the week of today. [] when today is not a date. */
export function yearGrid(year: OsYear | undefined, today: string, weeks: number = GRID_WEEKS): GridWeek[] {
  const win = gridWindow(year, today, weeks);
  if (!win) return [];
  // The levels are the quarters of the days of the grid, the same days the tiles count.
  const days = gridDays(year, today, weeks);
  const cuts = levelCuts(days);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const out: GridWeek[] = [];
  let lastMonth = '';
  for (let w = 0; w < weeks; w++) {
    const monday = win.firstMonday + w * 7;
    const cells: GridDay[] = [];
    for (let d = 0; d < 7; d++) {
      const n = monday + d;
      const date = ymdOf(n);
      const day = byDate.get(date);
      const inWindow = n >= win.first && n <= win.last;
      const level = day && inWindow ? (Math.max(1, levelOf(day.min, cuts)) as DayLevel) : 0;
      cells.push({ date, min: day && inWindow ? day.min : 0, ...(day?.runMi && inWindow ? { runMi: day.runMi } : {}), level, inWindow });
    }
    // The label is for the month of the Monday. The first column has a label too.
    const month = cells[0].date.slice(0, 7);
    out.push({ weekStart: cells[0].date, days: cells, ...(month !== lastMonth ? { monthLabel: month } : {}) });
    lastMonth = month;
  }
  // 53 weeks have the month of today at both ends: the old one gets its year, "Dec 2025".
  const labelled = out.filter((w) => w.monthLabel);
  const labels = monthLabels(labelled.map((w) => w.monthLabel as string), ymdOf(win.last));
  labelled.forEach((w, i) => (w.monthLabel = labels[i]));
  return out;
}

/** "Tue, Mar 4: 62 min, 6.2 mi run". With today, a date of another year has its year: "Wed, Dec 3, 2025: ...". */
export function dayText(day: { date: string; min: number; runMi?: number }, today?: string): string {
  const parts: string[] = [];
  if (day.min > 0) parts.push(`${Math.round(day.min)} min`);
  if (num(day.runMi) > 0) parts.push(`${one(num(day.runMi))} mi run`);
  return `${today ? longDayIn(day.date, today) : longDay(day.date)}: ${parts.length ? parts.join(', ') : 'no training'}`;
}

// ---------------------------------------------------------------------------
// Runs: weeks, steady blocks, drop-offs and insights
// ---------------------------------------------------------------------------

/** A week is steady at this share of the typical week, or more. */
export const STEADY_SHARE = 0.8;
/** A week is a drop-off week below this share of the typical week. */
export const DROP_SHARE = 0.4;
/** A steady block has this many weeks in a row, or more. */
export const STEADY_MIN_WEEKS = 3;
/** A drop-off has this many weeks in a row, or more. */
export const DROP_MIN_WEEKS = 2;
/** The rhythm needs this many weeks from the first run to today. */
export const RHYTHM_MIN_WEEKS = 4;

export type WaveRun = YearRun & {
  /** Days from the first day of the window. */
  dayIndex: number;
  /** "9:41", minutes per mile. '' with no time. */
  pace: string;
};

export type RunWeek = {
  /** The Monday. */
  weekStart: string;
  /** Run miles of the week, 1 decimal. */
  mi: number;
  runs: number;
  /** The window starts inside this week, or it is the week of today, so its miles can be less than the full week. */
  partial: boolean;
  /** At 80% of the typical week or more. */
  steady: boolean;
  /** Under 40% of the typical week, in a full week between the first and the last run. Never the week of today. */
  low: boolean;
};

/** A row of weeks. `from` is the Monday of the first week; `to` is the Sunday of the last week, or today when that comes first. */
export type RunSpan = {
  from: string;
  to: string;
  weeks: number;
  mi: number;
  /** A steady block that the week of today has not ended: it reaches today, or the last full week while this week is not steady yet. */
  open?: boolean;
};

export type RhythmInsights = {
  /** The 4 weeks in a row with the most miles. null with fewer than 4 weeks. */
  best4: RunSpan | null;
  longestDropOff: RunSpan | null;
  /**
   * The month with the most steady weeks, as 'YYYY-MM': December of two years is two months.
   * `of` is the number of weeks of that month in the window; a part week counts only when it is steady.
   */
  steadiestMonth: { month: string; weeks: number; of: number } | null;
};

export type RunRhythm = {
  /** 'none': no run. 'short': fewer than 4 weeks from the first run to today, so no blocks and no insights. */
  state: 'none' | 'short' | 'ok';
  /** First and last day of the window. '' when today is not a date. */
  from: string;
  to: string;
  windowDays: number;
  /** Oldest first. */
  runs: WaveRun[];
  /** Monday weeks from the start of the window to the week of today, oldest first. */
  weeks: RunWeek[];
  /** Weeks from the week of the first run to the week of today. */
  weeksOfData: number;
  /** The median miles of the weeks with a run: the "typical week". 0 with no run. */
  medianMi: number;
  totalMi: number;
  longestRun: WaveRun | null;
  steady: RunSpan[];
  dropOffs: RunSpan[];
  insights: RhythmInsights;
};

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The runs of the window that are real: a date, miles above 0, not after today. Oldest first. */
export function waveRuns(year: OsYear | undefined, today: string): WaveRun[] {
  const win = windowOf(year, today);
  const list = Array.isArray(year?.runs) ? year.runs : [];
  if (!win) return [];
  return list
    .filter((r) => r && num(r.mi) > 0 && dayNum(r.date) >= win.first && dayNum(r.date) <= win.last)
    .map((r, i) => ({ ...r, id: typeof r.id === 'string' && r.id ? r.id : `run-${i}`, dayIndex: dayNum(r.date) - win.first, pace: paceText(r.sec, r.mi) }))
    .sort((a, b) => a.dayIndex - b.dayIndex);
}

/**
 * Run miles by Monday week, from the week of the first day of the window to the week of today.
 * `steady` and `low` are against the median of the full weeks with a run.
 */
export function weeklyRunTotals(year: OsYear | undefined, today: string): RunWeek[] {
  const win = windowOf(year, today);
  if (!win) return [];
  const runs = waveRuns(year, today);
  const firstMonday = win.first - dowOfNum(win.first);
  const lastMonday = win.last - dowOfNum(win.last);
  const count = (lastMonday - firstMonday) / 7 + 1;
  const weeks: RunWeek[] = [];
  for (let i = 0; i < count; i++) {
    const monday = firstMonday + i * 7;
    // The week of today is not over, also on its Sunday: it is a part week.
    weeks.push({ weekStart: ymdOf(monday), mi: 0, runs: 0, partial: monday < win.first || i === count - 1, steady: false, low: false });
  }
  for (const r of runs) {
    const week = weeks[Math.floor((win.first + r.dayIndex - firstMonday) / 7)];
    week.mi += r.mi;
    week.runs += 1;
  }
  for (const w of weeks) w.mi = round1(w.mi);

  const mid = typicalWeek(weeks);
  if (mid <= 0) return weeks;
  const firstRun = weeks.findIndex((w) => w.runs > 0);
  const lastRun = weeks.length - 1 - [...weeks].reverse().findIndex((w) => w.runs > 0);
  weeks.forEach((w, i) => {
    w.steady = w.mi >= STEADY_SHARE * mid;
    // A low week counts only between two runs: after the week of the first run, up to the week of the last run.
    // A part week (the first of the window, the week of today) is never low.
    w.low = !w.partial && i < weeks.length - 1 && i > firstRun && i <= lastRun && w.mi < DROP_SHARE * mid;
  });
  return weeks;
}

/**
 * The median miles of the full weeks with a run. The part weeks at the two ends of the window are not in it:
 * they would pull it down. With no full week with a run, the part weeks are all there is.
 */
function typicalWeek(weeks: RunWeek[]): number {
  const full = weeks.filter((w) => w.mi > 0 && !w.partial).map((w) => w.mi);
  return median(full.length ? full : weeks.filter((w) => w.mi > 0).map((w) => w.mi));
}

/** Rows of `min` or more weeks in a row that pass the test. */
function spans(weeks: RunWeek[], test: (w: RunWeek) => boolean, min: number, today: string): RunSpan[] {
  const out: RunSpan[] = [];
  let start = -1;
  for (let i = 0; i <= weeks.length; i++) {
    const ok = i < weeks.length && test(weeks[i]);
    if (ok && start < 0) start = i;
    if (!ok && start >= 0) {
      if (i - start >= min) out.push(spanOf(weeks, start, i - 1, today));
      start = -1;
    }
  }
  return out;
}

function spanOf(weeks: RunWeek[], a: number, b: number, today: string): RunSpan {
  const sunday = addDays(weeks[b].weekStart, 6);
  return {
    from: weeks[a].weekStart,
    to: Number.isFinite(dayNum(today)) && sunday > today ? today : sunday,
    weeks: b - a + 1,
    mi: round1(weeks.slice(a, b + 1).reduce((sum, w) => sum + w.mi, 0)),
  };
}

/** 3 or more weeks in a row at 80% of the typical week or more. */
export function steadyBlocks(weeks: RunWeek[], today: string): RunSpan[] {
  const out = spans(weeks, (w) => w.steady, STEADY_MIN_WEEKS, today);
  // The week of today is not over, so it cannot end a block: a block that reaches the week before it is still open.
  const last = out[out.length - 1];
  const n = weeks.length;
  if (last && n > 0) {
    const end = dayNum(last.to);
    const thisMonday = dayNum(weeks[n - 1].weekStart);
    if (end >= thisMonday - 1) last.open = true;
  }
  return out;
}

/** 2 or more weeks in a row under 40% of the typical week, between two runs. */
export function dropOffs(weeks: RunWeek[], today: string): RunSpan[] {
  return spans(weeks, (w) => w.low, DROP_MIN_WEEKS, today);
}

export function rhythmInsights(weeks: RunWeek[], today: string): RhythmInsights {
  let best4: RunSpan | null = null;
  for (let i = 0; i + 4 <= weeks.length; i++) {
    const span = spanOf(weeks, i, i + 3, today);
    if (span.mi > 0 && span.mi >= (best4?.mi ?? 0)) best4 = span;
  }
  const longestDropOff = dropOffs(weeks, today).reduce<RunSpan | null>((best, d) => (d.weeks >= (best?.weeks ?? 0) ? d : best), null);

  // A week is in the month of its Thursday: the month that holds most of its days.
  const months = new Map<string, { weeks: number; of: number }>();
  for (const w of weeks) {
    const month = addDays(w.weekStart, 3).slice(0, 7);
    const m = months.get(month) ?? { weeks: 0, of: 0 };
    // A part week (the first of the window, the week of today) counts only when it is steady already.
    if (!w.partial || w.steady) m.of += 1;
    if (w.steady) m.weeks += 1;
    months.set(month, m);
  }
  let steadiestMonth: RhythmInsights['steadiestMonth'] = null;
  for (const [month, m] of months) {
    // A tie goes to the newest month. The map is in date order.
    if (m.weeks > 0 && m.weeks >= (steadiestMonth?.weeks ?? 0)) steadiestMonth = { month, ...m };
  }
  return { best4, longestDropOff, steadiestMonth };
}

/** All the wave needs, in one call. Never throws: a year that is not set gives state 'none'. */
export function runRhythm(year: OsYear | undefined, today: string): RunRhythm {
  const win = windowOf(year, today);
  const runs = waveRuns(year, today);
  const weeks = weeklyRunTotals(year, today);
  const firstRunWeek = weeks.findIndex((w) => w.runs > 0);
  const weeksOfData = firstRunWeek < 0 ? 0 : weeks.length - firstRunWeek;
  const state = !runs.length ? 'none' : weeksOfData < RHYTHM_MIN_WEEKS ? 'short' : 'ok';
  const ok = state === 'ok';
  return {
    state,
    from: win ? ymdOf(win.first) : '',
    to: win ? ymdOf(win.last) : '',
    windowDays: win ? win.last - win.first + 1 : 0,
    runs,
    weeks,
    weeksOfData,
    medianMi: round1(typicalWeek(weeks)),
    totalMi: round1(runs.reduce((sum, r) => sum + r.mi, 0)),
    longestRun: runs.reduce<WaveRun | null>((best, r) => (r.mi >= (best?.mi ?? 0) ? r : best), null),
    steady: ok ? steadyBlocks(weeks, today) : [],
    dropOffs: ok ? dropOffs(weeks, today) : [],
    insights: ok ? rhythmInsights(weeks, today) : { best4: null, longestDropOff: null, steadiestMonth: null },
  };
}

/** A tick on the first day of each month of the window. `label` is "Mar", or "Dec 2025" when the window has December of two years. */
export function monthTicks(from: string, to: string, today: string): { key: string; dayIndex: number; label: string }[] {
  const first = dayNum(from);
  const last = dayNum(to);
  if (!Number.isFinite(first) || !Number.isFinite(last)) return [];
  const ticks: { key: string; dayIndex: number }[] = [];
  for (let n = first; n <= last; n++) {
    const date = ymdOf(n);
    if (date.endsWith('-01')) ticks.push({ key: date.slice(0, 7), dayIndex: n - first });
  }
  const labels = monthLabels(ticks.map((t) => t.key), today);
  return ticks.map((t, i) => ({ ...t, label: labels[i] }));
}

// ---------------------------------------------------------------------------
// The sideways scroll of the two cards: the newest end shows first
// ---------------------------------------------------------------------------

/** The three numbers of a scroll area. An HTML element has them. */
export type ScrollBox = { clientWidth: number; scrollWidth: number; scrollLeft: number };

/** What the card knows about its scroll area between two events. */
export type EndPin = {
  /** The area is at its newest (right) end, so a new width keeps it there. False after the athlete scrolls away. */
  atEnd: boolean;
  /** The last position the athlete left it at. */
  left: number;
  /** The last width. 0 while the tab is hidden. */
  width: number;
};

export const newEndPin = (): EndPin => ({ atEnd: true, left: 0, width: 0 });

/** The slack for a position that is not a whole pixel. */
const END_SLACK = 2;

/**
 * Call on each new size of the area or of its content. Gives the scrollLeft to set, or null for no change.
 * At the end, the area stays at the end (also when a wide screen with no scroll becomes a phone).
 * After the athlete scrolls away, the position is theirs: it only comes back after a hidden tab lost it.
 */
export function pinOnResize(pin: EndPin, box: ScrollBox): number | null {
  if (!(box.clientWidth > 0)) {
    pin.width = 0;
    return null;
  }
  const max = Math.max(0, box.scrollWidth - box.clientWidth);
  const wasHidden = pin.width === 0;
  pin.width = box.clientWidth;
  const target = pin.atEnd ? max : wasHidden ? Math.min(pin.left, max) : null;
  if (target === null) return null;
  pin.left = target;
  return Math.abs(box.scrollLeft - target) > 0.5 ? target : null;
}

/** Call on each scroll event. A hidden area (no width) says nothing. */
export function pinOnScroll(pin: EndPin, box: ScrollBox): void {
  if (!(box.clientWidth > 0)) return;
  pin.left = box.scrollLeft;
  pin.atEnd = box.scrollLeft >= box.scrollWidth - box.clientWidth - END_SLACK;
}
