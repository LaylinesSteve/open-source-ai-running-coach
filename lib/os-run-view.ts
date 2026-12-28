/**
 * Pure helpers for the run cards of the Trends tab: heart rate drift, last run, sport mix.
 * No React and no fetch. Dates are YYYY-MM-DD strings, and all date maths is in UTC.
 */

import type { EntryKind } from './os-types';
import { ZONE_TOPS, type OsRunDetail, type OsRunDetails, type OsYear, type RunSplit } from './os-trends-types';

// ---------------------------------------------------------------------------
// Numbers and dates
// ---------------------------------------------------------------------------

export function isNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

const DAY_MS = 86400000;

function utcMs(ymd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof ymd === 'string' ? ymd : '');
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? ms : null;
}

/** "Sat, Mar 8". The same text on the server and in the browser. */
export function longDay(ymd: string): string {
  const ms = utcMs(ymd);
  if (ms === null) return typeof ymd === 'string' ? ymd : '';
  return new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** "Mar 8". */
export function shortDay(ymd: string): string {
  const ms = utcMs(ymd);
  if (ms === null) return typeof ymd === 'string' ? ymd : '';
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** The date `days` days after `ymd` (negative goes back). The input comes back when it is not a date. */
export function addDays(ymd: string, days: number): string {
  const ms = utcMs(ymd);
  return ms === null ? ymd : new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

/** "today", "yesterday", "5 days ago". '' when a date is not valid or the day is after today. */
export function agoText(ymd: string, today: string): string {
  const a = utcMs(ymd);
  const b = utcMs(today);
  if (a === null || b === null) return '';
  const days = Math.round((b - a) / DAY_MS);
  if (days < 0) return '';
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

/** Seconds per mile as "8:42". "–" when there is no pace. */
export function fmtPace(secPerMile: number | undefined): string {
  if (!isNum(secPerMile) || secPerMile <= 0) return '–';
  const total = Math.round(secPerMile);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Seconds as "1:42:05" or "42:05". */
export function fmtDuration(sec: number | undefined): string {
  if (!isNum(sec) || sec <= 0) return '–';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Miles with one decimal: "14.2". */
export function fmtMi(mi: number | undefined): string {
  return isNum(mi) ? mi.toFixed(1) : '0.0';
}

/** The middle value. null for an empty list. */
export function median(values: number[]): number | null {
  const sorted = values.filter(isNum).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function runList(details: OsRunDetails | undefined): OsRunDetail[] {
  const runs = details?.runs;
  return Array.isArray(runs) ? runs.filter((r) => !!r && typeof r.date === 'string') : [];
}

// ---------------------------------------------------------------------------
// Heart rate drift
// ---------------------------------------------------------------------------

/** Under this drift a run is steady. */
export const DRIFT_OK = 5;
/** Above this drift a run faded a lot. */
export const DRIFT_HIGH = 10;

export type DriftLevel = 'green' | 'amber' | 'red';

export function driftLevel(drift: number): DriftLevel {
  return drift > DRIFT_HIGH ? 'red' : drift >= DRIFT_OK ? 'amber' : 'green';
}

/** The level in words, so color is not the only mark. */
export function driftWord(drift: number): string {
  const level = driftLevel(drift);
  return level === 'green' ? 'steady' : level === 'amber' ? 'some fade' : 'a big fade';
}

/** "3.8%". Negative values keep their sign. */
export function fmtDrift(drift: number): string {
  return `${drift.toFixed(1)}%`;
}

export type DriftRun = { id: string; date: string; title: string; mi: number; sec: number; drift: number };

/** The runs with a drift number, oldest first. */
export function driftRuns(details: OsRunDetails | undefined): DriftRun[] {
  return runList(details)
    .filter((r) => !r.empty && isNum(r.drift))
    .map((r) => ({ id: String(r.id), date: r.date, title: r.title ?? '', mi: isNum(r.mi) ? r.mi : 0, sec: isNum(r.sec) ? r.sec : 0, drift: r.drift as number }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** "Sat, Mar 8: 14.2 mi, drift 3.8%: steady". */
export function driftLine(run: DriftRun): string {
  return `${longDay(run.date)}: ${fmtMi(run.mi)} mi, drift ${fmtDrift(run.drift)}: ${driftWord(run.drift)}`;
}

export type DriftTrend = {
  /** Median of the last 3 runs. */
  recent: number;
  /** Median of the 3 runs before those. */
  before: number;
  /** recent - before. Negative is better. */
  change: number;
  direction: 'better' | 'worse' | 'same';
};

/** The trend needs 6 runs with a drift number. A change under 1 point counts as the same. */
export function driftTrend(runs: DriftRun[]): DriftTrend | null {
  if (runs.length < 6) return null;
  const recent = median(runs.slice(-3).map((r) => r.drift));
  const before = median(runs.slice(-6, -3).map((r) => r.drift));
  if (recent === null || before === null) return null;
  const change = recent - before;
  return { recent, before, change, direction: change <= -1 ? 'better' : change >= 1 ? 'worse' : 'same' };
}

/** Median of the newest `count` runs (fewer when the list is shorter). null for no runs. */
export function driftMedian(runs: DriftRun[], count = 5): number | null {
  return median(runs.slice(-count).map((r) => r.drift));
}

// ---------------------------------------------------------------------------
// One run: splits and zones
// ---------------------------------------------------------------------------

/** How many runs the select of the LAST RUN card offers. */
export const DETAIL_PICKS = 8;

function goodSplits(run: OsRunDetail): RunSplit[] {
  return Array.isArray(run.splits) ? run.splits.filter((s) => !!s && isNum(s.pace) && s.pace > 0 && isNum(s.mi) && s.mi > 0) : [];
}

function goodZones(run: OsRunDetail): number[] | null {
  const z = run.zones;
  if (!Array.isArray(z) || z.length < 5) return null;
  const secs = z.slice(0, 5).map((v) => (isNum(v) && v > 0 ? v : 0));
  return secs.some((v) => v > 0) ? secs : null;
}

/** The newest runs that have splits or zones to show, newest first. */
export function detailRuns(details: OsRunDetails | undefined, max = DETAIL_PICKS): OsRunDetail[] {
  return runList(details)
    .filter((r) => !r.empty && (goodSplits(r).length > 0 || goodZones(r) !== null))
    .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0))
    .slice(0, max);
}

export type SplitBar = RunSplit & {
  /** Height of the bar, 30 to 100. Taller is faster. */
  height: number;
  /** Width of the bar as a share of a full mile, 0.3 to 1. */
  width: number;
  /** True for a last split under a full mile. */
  part: boolean;
  fastest: boolean;
  slowest: boolean;
};

export type SplitView = {
  bars: SplitBar[];
  /** Fastest and slowest full mile. Not set with fewer than two full miles. */
  fastest?: SplitBar;
  slowest?: SplitBar;
  anyHr: boolean;
};

/** A split under this many miles is a part of a mile. */
const FULL_MILE = 0.95;

export function splitView(run: OsRunDetail | undefined): SplitView {
  const splits = run ? goodSplits(run) : [];
  if (!splits.length) return { bars: [], anyHr: false };
  const speeds = splits.map((s) => 1 / s.pace);
  const lo = Math.min(...speeds);
  const hi = Math.max(...speeds);
  const full = splits.filter((s) => s.mi >= FULL_MILE);
  const ranked = full.length >= 2 ? [...full].sort((a, b) => a.pace - b.pace) : [];
  const fastMile = ranked[0];
  const slowMile = ranked[ranked.length - 1];
  const bars: SplitBar[] = splits.map((s, i) => ({
    ...s,
    height: hi - lo < 1e-9 ? 70 : 30 + (70 * (speeds[i] - lo)) / (hi - lo),
    width: Math.min(1, Math.max(0.3, s.mi)),
    part: s.mi < FULL_MILE,
    fastest: !!fastMile && s === fastMile && fastMile !== slowMile,
    slowest: !!slowMile && s === slowMile && fastMile !== slowMile,
  }));
  const fastest = bars.find((b) => b.fastest);
  const slowest = bars.find((b) => b.slowest);
  return { bars, fastest, slowest, anyHr: bars.some((b) => isNum(b.hr)) };
}

/** "Mile 3: 8:42 per mile, 148 bpm". */
export function splitText(bar: SplitBar): string {
  const name = bar.part ? `Last ${bar.mi.toFixed(2)} mile` : `Mile ${bar.mile}`;
  return `${name}: ${fmtPace(bar.pace)} per mile${isNum(bar.hr) ? `, ${Math.round(bar.hr)} bpm` : ''}`;
}

export const ZONE_NAMES = ['Very easy', 'Easy', 'Steady', 'Hard', 'Very hard'] as const;

export type ZoneRow = {
  /** 1 to 5. */
  zone: number;
  name: string;
  sec: number;
  /** Rounded minutes. */
  min: number;
  /** Share of the heart rate time, 0 to 100, rounded. */
  pct: number;
  /** "under 136 bpm", "136 to 149 bpm", "above 166 bpm". '' with no threshold heart rate. */
  range: string;
};

export type ZoneView = {
  rows: ZoneRow[];
  totalSec: number;
  /** Share of zones 1 and 2, 0 to 100, rounded. */
  easyPct: number;
};

/** null when the run has no time in zones. */
export function zoneView(run: OsRunDetail | undefined, thresholdHr?: number): ZoneView | null {
  const secs = run ? goodZones(run) : null;
  if (!secs) return null;
  const totalSec = secs.reduce((a, b) => a + b, 0);
  const tops = isNum(thresholdHr) && thresholdHr > 0 ? ZONE_TOPS.map((t) => Math.round(t * thresholdHr)) : null;
  const rows: ZoneRow[] = secs.map((sec, i) => ({
    zone: i + 1,
    name: ZONE_NAMES[i],
    sec,
    min: Math.round(sec / 60),
    pct: Math.round((sec / totalSec) * 100),
    range: !tops ? '' : i === 0 ? `under ${tops[0]} bpm` : i === 4 ? `above ${tops[3]} bpm` : `${tops[i - 1]} to ${tops[i]} bpm`,
  }));
  return { rows, totalSec, easyPct: Math.round(((secs[0] + secs[1]) / totalSec) * 100) };
}

/** One sentence on the share of easy running. */
export function easySentence(view: ZoneView): string {
  const p = view.easyPct;
  const lead = `${p}% of this run was easy (zones 1 and 2).`;
  if (p >= 75) return `${lead} That is how most of your miles should feel.`;
  if (p >= 40) return `${lead} The rest was steady or hard work, which is fine for a workout or a hilly route.`;
  return `${lead} This was a hard day, so keep the next run easy.`;
}

/** "14.2 mi · 2:05:10 · 8:49 per mile". */
export function runSummary(run: OsRunDetail): string {
  const parts = [`${fmtMi(run.mi)} mi`];
  if (isNum(run.sec) && run.sec > 0) {
    parts.push(fmtDuration(run.sec));
    if (isNum(run.mi) && run.mi > 0) parts.push(`${fmtPace(run.sec / run.mi)} per mile`);
  }
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Sport mix
// ---------------------------------------------------------------------------

/** The order of the donut and the list. */
export const SPORT_ORDER: EntryKind[] = ['run', 'gym', 'strength', 'yoga', 'ride', 'walk', 'other'];

export const SPORT_LABEL: Record<EntryKind, string> = {
  run: 'Run',
  gym: 'Gym',
  strength: 'Strength',
  yoga: 'Yoga',
  ride: 'Ride',
  walk: 'Walk',
  other: 'Other',
};

export type SportRow = {
  kind: EntryKind;
  label: string;
  sec: number;
  /** Hours, 1 decimal. */
  hours: number;
  /** Share of the total, 0 to 1. */
  share: number;
  /** Share in percent, rounded. "<1" is the text for a small share. */
  pct: number;
  /** Where the part starts on the donut, 0 to 1. */
  start: number;
};

export type SportView = { rows: SportRow[]; totalSec: number; totalHours: number };

export function sportView(year: OsYear | undefined): SportView {
  const raw = year?.sport90 ?? {};
  let totalSec = 0;
  const secs = SPORT_ORDER.map((kind) => {
    const v = raw[kind];
    const sec = isNum(v) && v > 0 ? v : 0;
    totalSec += sec;
    return { kind, sec };
  }).filter((r) => r.sec > 0);
  let start = 0;
  const rows = secs.map(({ kind, sec }) => {
    const share = sec / totalSec;
    const row: SportRow = { kind, label: SPORT_LABEL[kind], sec, hours: Math.round(sec / 360) / 10, share, pct: Math.round(share * 100), start };
    start += share;
    return row;
  });
  return { rows, totalSec, totalHours: Math.round(totalSec / 360) / 10 };
}

/** "12.5", or "0.3". Hours under 0.05 show as "<0.1". */
export function fmtHours(sec: number): string {
  const h = sec / 3600;
  return h > 0 && h < 0.05 ? '<0.1' : h.toFixed(1);
}

export function fmtPct(row: SportRow): string {
  return row.pct < 1 ? '<1%' : `${row.pct}%`;
}

/** One sentence on the balance of the mix. '' with no training. */
export function sportSentence(view: SportView): string {
  if (!view.rows.length) return '';
  const pctOf = (kinds: EntryKind[]) => Math.round(view.rows.filter((r) => kinds.includes(r.kind)).reduce((a, r) => a + r.share, 0) * 100);
  const run = pctOf(['run']);
  const strong = pctOf(['gym', 'strength']);
  const rest = pctOf(['yoga', 'ride', 'walk', 'other']);
  if (run === 0) {
    return strong > 0
      ? `No running in this window. Gym and strength work is ${strong}% of your training time.`
      : 'No running in this window. All of your training time is other sports.';
  }
  if (run >= 100) return 'All of your training time is running. A little strength work each week helps your legs last on long days.';
  const parts = [`Running is ${run}% of your training time.`];
  if (strong > 0) parts.push(`Gym and strength work is ${strong}%${rest > 0 ? `, and other sports are ${rest}%` : ''}.`);
  else parts.push(`Other sports are ${rest}%. A little strength work each week helps your legs last on long days.`);
  return parts.join(' ');
}
