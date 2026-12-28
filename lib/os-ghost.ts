/**
 * Ghost run: the athlete of now against the athlete of months ago, at the same distance.
 *
 * Pure functions only. The data is the list of whole runs of one year (date, miles, moving time, heart rate).
 * There are no splits and no best efforts, so a run counts as a whole. These are training runs, not races:
 * the texts say "fastest training run near this distance" and never call a run a record.
 */

import type { OsYear, YearRun } from './os-trends-types';

export type GhostDistanceKey = '5k' | '10k' | 'half' | 'long';
export type GhostOptionKey = 'm3' | 'm6' | 'm12' | 'best';

/** The "now" window, in days, today included. Each "months ago" window has the same length. */
export const GHOST_WINDOW_DAYS = 42;
/** A run counts for a distance from this share below it to this share above it. */
export const GHOST_BELOW = 0.05;
export const GHOST_ABOVE = 0.12;
/** A "long run" has this many miles or more. */
export const GHOST_LONG_MILES = 15;
/** Riegel's exponent: t2 = t1 * (d2 / d1) ^ 1.06. */
export const RIEGEL = 1.06;
/** A pace faster than this (seconds per mile) is a GPS error or a ride saved as a run. The run does not count. */
export const GHOST_MIN_PACE = 210;

type DistanceDef = {
  key: GhostDistanceKey;
  /** The short label of the button. */
  label: string;
  /** The name in a sentence. */
  name: string;
  /** The exact miles. Not set for the long run, which compares pace. */
  miles?: number;
  /** The gauge shows from minus this to plus this. Seconds, or seconds per mile for the long run. */
  scale: number;
};

export const GHOST_DISTANCES: readonly DistanceDef[] = [
  { key: '5k', label: '5K', name: '5K', miles: 3.107, scale: 120 },
  { key: '10k', label: '10K', name: '10K', miles: 6.214, scale: 240 },
  { key: 'half', label: 'Half', name: 'half marathon', miles: 13.109, scale: 600 },
  { key: 'long', label: 'Long run', name: 'long run', scale: 90 },
];

export const GHOST_OPTIONS: readonly { key: GhostOptionKey; label: string; months?: number; who: string }[] = [
  { key: 'm3', label: '3 months ago', months: 3, who: 'you 3 months ago' },
  { key: 'm6', label: '6 months ago', months: 6, who: 'you 6 months ago' },
  { key: 'm12', label: '12 months ago', months: 12, who: 'you 12 months ago' },
  { key: 'best', label: 'Your best', who: 'your best' },
];

export type GhostRun = {
  id: string;
  date: string;
  title: string;
  /** The real miles of the run. */
  mi: number;
  /** The real moving time, seconds. */
  sec: number;
  /** The time at the exact distance (Riegel), whole seconds. For the long run: the real time. */
  scaledSec: number;
  /** Seconds per mile, whole seconds: of the scaled time for a fixed distance, of the real run for the long run. */
  pace: number;
  hr?: number;
};

export type GhostCompare = {
  option: GhostOptionKey;
  label: string;
  /** "you 6 months ago", "your best". */
  who: string;
  /** First and last day of the window of the ghost, YYYY-MM-DD. */
  from: string;
  to: string;
  ghost: GhostRun | null;
  /**
   * Now minus ghost. Negative = the athlete is faster now. Seconds of scaled time for a fixed distance,
   * seconds per mile for the long run. Null when one of the two runs is missing.
   */
  diffSec: number | null;
};

export type GhostDistance = {
  key: GhostDistanceKey;
  label: string;
  name: string;
  /** The exact miles, or null for the long run. */
  miles: number | null;
  /** True for the long run: the comparison is pace, and diffSec is seconds per mile. */
  byPace: boolean;
  /** The gauge shows from -scale to +scale. */
  scale: number;
  /** The fastest counted run of the last GHOST_WINDOW_DAYS days. */
  now: GhostRun | null;
  /** One entry for each ghost option, in the order of GHOST_OPTIONS. */
  options: GhostCompare[];
  /** True when there is a now run and at least one ghost. */
  hasData: boolean;
};

export type GhostResult = {
  /** One entry for each distance, in the order of GHOST_DISTANCES. */
  distances: GhostDistance[];
  /** True when at least one distance has data. */
  hasAny: boolean;
  /** The first combination with data, or null. */
  first: { distance: GhostDistanceKey; option: GhostOptionKey } | null;
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;

function isYmd(value: unknown): value is string {
  return typeof value === 'string' && YMD.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
}

/** The date plus a number of days. Date maths in UTC, so the time zone of the machine has no effect. */
export function addDays(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The same day of the month, a number of months before. Mar 31 minus 1 month is Feb 28 (or 29). */
export function monthsBefore(ymd: string, months: number): string {
  let y = Number(ymd.slice(0, 4));
  let m = Number(ymd.slice(5, 7)) - months;
  while (m < 1) {
    m += 12;
    y -= 1;
  }
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const d = Math.min(Number(ymd.slice(8, 10)), last);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Riegel's formula: the time for `toMi` from a time over `fromMi`. */
export function riegel(sec: number, fromMi: number, toMi: number): number {
  if (!(sec > 0) || !(fromMi > 0) || !(toMi > 0)) return 0;
  return sec * Math.pow(toMi / fromMi, RIEGEL);
}

/** True when the miles of a run count for the distance. */
export function countsFor(mi: number, def: { miles?: number }): boolean {
  if (!Number.isFinite(mi) || mi <= 0) return false;
  if (def.miles === undefined) return mi >= GHOST_LONG_MILES;
  return mi >= def.miles * (1 - GHOST_BELOW) && mi <= def.miles * (1 + GHOST_ABOVE);
}

function toGhostRun(run: YearRun, def: DistanceDef): GhostRun | null {
  if (!run || !isYmd(run.date) || !Number.isFinite(run.sec) || run.sec <= 0 || !countsFor(run.mi, def)) return null;
  if (run.sec / run.mi < GHOST_MIN_PACE) return null;
  const scaled = def.miles === undefined ? run.sec : riegel(run.sec, run.mi, def.miles);
  const scaledSec = Math.round(scaled);
  const pace = Math.round(scaled / (def.miles ?? run.mi));
  if (scaledSec <= 0 || pace <= 0) return null;
  const out: GhostRun = { id: String(run.id ?? ''), date: run.date, title: typeof run.title === 'string' ? run.title : '', mi: run.mi, sec: run.sec, scaledSec, pace };
  if (typeof run.hr === 'number' && Number.isFinite(run.hr) && run.hr > 0) out.hr = Math.round(run.hr);
  return out;
}

/** The number that ranks a run: lower is faster. */
function rank(run: GhostRun, byPace: boolean): number {
  return byPace ? run.pace : run.scaledSec;
}

/** The fastest run with a date from `from` to `to`, both included. With a tie, the newest. */
function fastest(runs: GhostRun[], from: string, to: string, byPace: boolean): GhostRun | null {
  let best: GhostRun | null = null;
  for (const r of runs) {
    if (r.date < from || r.date > to) continue;
    if (!best || rank(r, byPace) < rank(best, byPace) || (rank(r, byPace) === rank(best, byPace) && r.date > best.date)) best = r;
  }
  return best;
}

/**
 * All comparisons of the card. `today` is the local date of the athlete; with a bad value the last day of the year window is used.
 * A missing year, or a year with no runs, gives the same shape with no data.
 */
export function buildGhost(year: OsYear | undefined | null, today: string): GhostResult {
  const end = isYmd(today) ? today : isYmd(year?.to) ? year.to : null;
  const runs = Array.isArray(year?.runs) ? year.runs : [];
  const nowFrom = end ? addDays(end, -(GHOST_WINDOW_DAYS - 1)) : '';
  const half = GHOST_WINDOW_DAYS / 2;

  const distances: GhostDistance[] = GHOST_DISTANCES.map((def) => {
    const byPace = def.miles === undefined;
    const counted = end ? runs.map((r) => toGhostRun(r, def)).filter((r): r is GhostRun => r !== null) : [];
    const now = end ? fastest(counted, nowFrom, end, byPace) : null;
    const options: GhostCompare[] = GHOST_OPTIONS.map((opt) => {
      let from = '';
      let to = '';
      if (end) {
        if (opt.months) {
          const centre = monthsBefore(end, opt.months);
          from = addDays(centre, -half);
          to = addDays(centre, half - 1);
        } else {
          // "Your best": all days before the now window.
          from = '0000-01-01';
          to = addDays(nowFrom, -1);
        }
      }
      const ghost = end ? fastest(counted, from, to, byPace) : null;
      const diffSec = now && ghost ? rank(now, byPace) - rank(ghost, byPace) : null;
      return { option: opt.key, label: opt.label, who: opt.who, from, to, ghost, diffSec };
    });
    return {
      key: def.key,
      label: def.label,
      name: def.name,
      miles: def.miles ?? null,
      byPace,
      scale: def.scale,
      now,
      options,
      hasData: !!now && options.some((o) => o.ghost !== null),
    };
  });

  const firstDistance = distances.find((d) => d.hasData);
  const firstOption = firstDistance?.options.find((o) => o.ghost !== null);
  return {
    distances,
    hasAny: !!firstDistance,
    first: firstDistance && firstOption ? { distance: firstDistance.key, option: firstOption.option } : null,
  };
}

// ---------------------------------------------------------------------------
// Texts
// ---------------------------------------------------------------------------

/** 72 -> "1:12", 3725 -> "1:02:05". The sign is dropped. */
export function clock(sec: number): string {
  const s = Math.round(Math.abs(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-03-09" -> "Mar 9, 2026". */
export function ghostDate(ymd: string): string {
  const month = MONTHS[Number(ymd.slice(5, 7)) - 1];
  return month ? `${month} ${Number(ymd.slice(8, 10))}, ${ymd.slice(0, 4)}` : ymd;
}

/** "1:12 ahead of you 6 months ago", "0:45 behind your best", "Level with you 3 months ago". '' with no difference. */
export function ghostHeadline(distance: Pick<GhostDistance, 'byPace'>, compare: Pick<GhostCompare, 'diffSec' | 'who'>): string {
  const diff = compare.diffSec;
  if (diff === null || !Number.isFinite(diff)) return '';
  if (Math.round(diff) === 0) return `Level with ${compare.who}`;
  const per = distance.byPace ? ' per mile' : '';
  return diff < 0 ? `${clock(diff)}${per} ahead of ${compare.who}` : `${clock(diff)}${per} behind ${compare.who}`;
}

/** The full sentence of a comparison, for the text equivalent of the gauge. */
export function ghostSummary(distance: GhostDistance, compare: GhostCompare): string {
  const head = ghostHeadline(distance, compare);
  if (!head || !distance.now || !compare.ghost) return `No ${distance.name} comparison yet.`;
  const lower = head.charAt(0).toLowerCase() + head.slice(1);
  const value = (r: GhostRun) => (distance.byPace ? `${clock(r.pace)} per mile` : clock(r.scaledSec));
  const over = Math.abs(compare.diffSec ?? 0) > distance.scale ? ' This is past the end of the gauge.' : '';
  return `${distance.byPace ? 'Long run' : distance.name}: you are ${lower}. Now ${value(distance.now)}, then ${value(compare.ghost)}.${over}`;
}

/** One line for one run: date, miles, time, pace per mile, and the heart rate when `withHr` is set. */
export function ghostRunLine(distance: Pick<GhostDistance, 'byPace' | 'name'>, run: GhostRun, withHr: boolean): string {
  const miles = `${run.mi.toFixed(run.mi >= 100 ? 0 : 1)} mi`;
  const parts = distance.byPace
    ? [ghostDate(run.date), `${miles} in ${clock(run.sec)}`, `${clock(run.pace)} per mile`]
    : [ghostDate(run.date), `${miles} in ${clock(run.sec)}`, `${clock(run.scaledSec)} as a ${distance.name}`, `${clock(run.pace)} per mile`];
  if (withHr && run.hr) parts.push(`average heart rate ${run.hr} bpm`);
  return parts.join(' · ');
}

/** A note when the two runs have heart rates more than 5 bpm apart. '' when not, or when one run has no heart rate. */
export function ghostHrNote(now: GhostRun | null, ghost: GhostRun | null): string {
  if (!now?.hr || !ghost?.hr) return '';
  const gap = now.hr - ghost.hr;
  if (Math.abs(gap) <= 5) return '';
  return `Your average heart rate was ${Math.abs(gap)} bpm ${gap > 0 ? 'higher' : 'lower'} on the run of now, so the two efforts were not equal. Read the gap with care.`;
}

/** The position of the needle: -1 (full behind) to 1 (full ahead). */
export function ghostNeedle(diffSec: number | null, scale: number): number {
  if (diffSec === null || !Number.isFinite(diffSec) || !(scale > 0)) return 0;
  return Math.max(-1, Math.min(1, -diffSec / scale));
}
