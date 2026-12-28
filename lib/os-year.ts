/**
 * The data of the year cards and of the recovery lines of the Trends tab.
 * Pure functions: no server import, no clock. The caller gives "today" as a local YYYY-MM-DD string.
 */

import type { EntryKind, TrainingEntry } from './os-types';
import { RECOVERY_LIMITS, type RecoveryDay } from './recovery-types';
import {
  RECOVERY_TREND_DAYS,
  SPORT_SPLIT_DAYS,
  YEAR_DAYS,
  type OsYear,
  type RecoveryPoint,
  type YearDay,
  type YearRun,
} from './os-trends-types';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A baseline needs this many values. The same number as in lib/recovery.ts. */
const MIN_BASELINE_VALUES = 7;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Move a YYYY-MM-DD date by whole days. UTC maths, so the time zone of the machine has no effect. */
function shift(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function round(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * One year of the training log, for the year cards.
 * 'entries' can be in any order and can hold days outside the window: those are ignored.
 * A day is in 'days' when it has training time or run miles.
 */
export function buildYear(entries: TrainingEntry[], today: string): OsYear {
  const from = shift(today, -(YEAR_DAYS - 1));
  const sportFrom = shift(today, -(SPORT_SPLIT_DAYS - 1));

  const secByDate = new Map<string, number>();
  const runMiByDate = new Map<string, number>();
  const sport90: Partial<Record<EntryKind, number>> = {};
  const runs: { run: YearRun; startAt: string }[] = [];

  for (const e of entries ?? []) {
    if (!e || typeof e.date !== 'string' || !YMD.test(e.date)) continue;
    if (e.date < from || e.date > today) continue;

    const dur = Math.max(0, num(e.durationSec) ?? 0);
    if (dur > 0) {
      secByDate.set(e.date, (secByDate.get(e.date) ?? 0) + dur);
      if (e.date >= sportFrom) sport90[e.kind] = (sport90[e.kind] ?? 0) + dur;
    }

    if (e.kind !== 'run') continue;
    const mi = Math.max(0, num(e.distanceMi) ?? 0);
    if (mi > 0) runMiByDate.set(e.date, (runMiByDate.get(e.date) ?? 0) + mi);

    // Moving time first: the pace of a run must not count the stops.
    const sec = Math.round(Math.max(0, num(e.strava?.movingSec) ?? dur));
    const mi2 = round(mi, 2);
    if (mi2 <= 0 || sec <= 0) continue;
    const run: YearRun = { id: e.id, date: e.date, title: e.title ?? '', mi: mi2, sec };
    const hr = num(e.avgHr);
    if (hr !== undefined && hr > 0) run.hr = Math.round(hr);
    const elev = num(e.elevationFt);
    if (elev !== undefined) run.elevFt = Math.round(elev);
    runs.push({ run, startAt: e.startAt ?? e.startLocal ?? '' });
  }

  const dates = new Set<string>([...secByDate.keys(), ...runMiByDate.keys()]);
  const days: YearDay[] = [];
  for (const date of [...dates].sort()) {
    const min = Math.round((secByDate.get(date) ?? 0) / 60);
    const runMi = round(runMiByDate.get(date) ?? 0, 1);
    const day: YearDay = { date, min };
    if (runMi > 0) day.runMi = runMi;
    if (min > 0 || runMi > 0) days.push(day);
  }

  runs.sort(
    (a, b) =>
      (a.run.date < b.run.date ? -1 : a.run.date > b.run.date ? 1 : 0) ||
      (a.startAt < b.startAt ? -1 : a.startAt > b.startAt ? 1 : 0)
  );

  for (const kind of Object.keys(sport90) as EntryKind[]) sport90[kind] = Math.round(sport90[kind] ?? 0);

  return { from, to: today, days, runs: runs.map((r) => r.run), sport90 };
}

/**
 * The recovery days of the trend, oldest first: at most RECOVERY_TREND_DAYS days that end today.
 * Only days of the input are in the list. Each baseline is the median of the 28 days before the day,
 * read from the whole input (also from days that are too old for the list), and needs 7 values.
 */
export function recoveryPoints(days: RecoveryDay[], today: string): RecoveryPoint[] {
  const byDate = new Map<string, RecoveryDay>();
  for (const day of days ?? []) {
    if (!day || typeof day.date !== 'string' || !YMD.test(day.date)) continue;
    // The input is newest first with one row per date. The first row of a date wins.
    if (!byDate.has(day.date)) byDate.set(day.date, day);
  }

  const baseOf = (date: string, pick: (day: RecoveryDay) => number | undefined): number | undefined => {
    const values: number[] = [];
    for (let back = 1; back <= RECOVERY_LIMITS.baselineDays; back++) {
      const row = byDate.get(shift(date, -back));
      const value = row ? num(pick(row)) : undefined;
      if (value !== undefined) values.push(value);
    }
    return values.length >= MIN_BASELINE_VALUES ? round(median(values), 1) : undefined;
  };

  const out: RecoveryPoint[] = [];
  for (let back = RECOVERY_TREND_DAYS - 1; back >= 0; back--) {
    const date = shift(today, -back);
    const day = byDate.get(date);
    if (!day) continue;

    const point: RecoveryPoint = { date };
    const set = <K extends keyof RecoveryPoint>(key: K, value: RecoveryPoint[K] | undefined) => {
      if (value !== undefined) point[key] = value;
    };
    const hours = (sec: number | undefined) => (sec === undefined || sec <= 0 ? undefined : round(sec / 3600, 1));

    set('hrv', num(day.hrv?.lastNightAvg));
    set('hrvLow', num(day.hrv?.balancedLow));
    set('hrvHigh', num(day.hrv?.balancedHigh));
    set('hrvBase', baseOf(date, (d) => d.hrv?.lastNightAvg));
    set('restingHr', num(day.restingHr));
    set('restingBase', baseOf(date, (d) => d.restingHr));
    set('sleepHours', hours(num(day.sleep?.seconds)));
    set('sleepNeedHours', hours(num(day.sleep?.needSec)));
    set('sleepScore', num(day.sleep?.score));
    set('batteryHigh', num(day.bodyBattery?.high));
    out.push(point);
  }
  return out;
}
