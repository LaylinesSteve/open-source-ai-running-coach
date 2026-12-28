/**
 * The readiness score of the Trends tab, and the day series of the HRV and resting heart rate cards.
 * Pure and client-safe: no I/O, no AI, no clock. The page gives "today".
 *
 * The score is the app's own estimate from the watch data and the training-load model.
 * It is not Garmin's training readiness, and it is not a medical opinion.
 */
import type { Readiness, ReadinessPart, RecoveryPoint } from './os-trends-types';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The weight of each part in the score. */
export const READINESS_WEIGHTS: Record<ReadinessPart['key'], number> = { hrv: 3, restingHr: 2, sleep: 2, battery: 1, form: 2 };

export const READINESS_LABELS: Record<ReadinessPart['key'], string> = {
  hrv: 'HRV',
  restingHr: 'Resting heart rate',
  sleep: 'Sleep',
  battery: 'Body Battery',
  form: 'Training form',
};

/**
 * The word for the state of a part. It rates the part, not the value:
 * a high resting heart rate is "poor", not "low".
 */
export const READINESS_STATE_WORD: Record<ReadinessPart['state'], string> = { good: 'good', ok: 'fair', low: 'poor' };

/** The order of the parts in the list. */
export const READINESS_KEYS: ReadinessPart['key'][] = ['hrv', 'restingHr', 'sleep', 'battery', 'form'];

export const READINESS_RULES = {
  /** An HRV this share under normal gives 0. */
  hrvDrop: 0.15,
  /** A resting heart rate this many bpm over normal gives 0. */
  restingOver: 8,
  /** A resting heart rate this many bpm over normal, for a few days, is a sign to rest. The Today tab uses the same limit. */
  restingRaised: 5,
  /** The days in a row for that sign. */
  restingRaisedDays: 3,
  /** Sleep this many hours short of the need gives 0. */
  sleepShort: 3,
  /** The sleep need when the watch gives none, hours. */
  sleepNeed: 8,
  /** A part needs this share for "good", and this share for "fair". Under that it is "poor". */
  good: 0.7,
  ok: 0.4,
  /** A score needs this many parts. */
  minParts: 2,
  /** The score limits of the three levels. */
  ready: 70,
  steady: 40,
} as const;

/** Form (fitness minus fatigue) to a share, as points of a line. Above the last point the share stays. */
const FORM_CURVE: [number, number][] = [
  [-30, 0],
  [-10, 0.6],
  [0, 1],
  [10, 1],
  [25, 0.8],
];

/** The date `days` days after a YYYY-MM-DD date, in UTC. An invalid date comes back as it is. */
export function addDays(ymd: string, days: number): string {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(ms)) return ymd;
  return new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

/** The value when it is a finite number in the range, else undefined. */
function inRange(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function stateOf(share: number): ReadinessPart['state'] {
  return share >= READINESS_RULES.good ? 'good' : share >= READINESS_RULES.ok ? 'ok' : 'low';
}

/** "6.5", "8": one decimal at most. */
function one(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function part(key: ReadinessPart['key'], share: number, text: string): ReadinessPart {
  const safe = clamp01(share);
  return { key, label: READINESS_LABELS[key], text, share: Math.round(safe * 100) / 100, state: stateOf(safe) };
}

/** Garmin's balanced range of a day, when both ends are set and in order. */
function rangeOf(point: RecoveryPoint): { low: number; high: number } | undefined {
  const low = inRange(point.hrvLow, 1, 300);
  const high = inRange(point.hrvHigh, 1, 300);
  return low !== undefined && high !== undefined && high >= low ? { low, high } : undefined;
}

/** "4% above your normal", "same as your normal". */
function pctText(value: number, normal: number): string {
  const pct = Math.round(((value - normal) / normal) * 100);
  return pct === 0 ? 'same as your normal' : `${Math.abs(pct)}% ${pct > 0 ? 'above' : 'under'} your normal`;
}

/** The reading of one night's HRV against the range or the baseline of the day. '' when there is nothing to compare with. */
export function hrvCompare(point: RecoveryPoint): string {
  const hrv = inRange(point.hrv, 1, 300);
  if (hrv === undefined) return '';
  const range = rangeOf(point);
  if (range) {
    const span = `${Math.round(range.low)}-${Math.round(range.high)} ms`;
    if (hrv < range.low) return `under your balanced range (${span})`;
    return hrv > range.high ? `above your balanced range (${span})` : `in your balanced range (${span})`;
  }
  const base = inRange(point.hrvBase, 1, 300);
  return base === undefined ? '' : pctText(hrv, base);
}

/**
 * The whole bpm of a resting heart rate over (+) or under (-) the baseline. undefined with no baseline.
 * The text, the care mark and the count of raised days all use this one number, so they agree.
 */
export function restingDiff(point: RecoveryPoint): number | undefined {
  const hr = inRange(point.restingHr, 20, 150);
  const base = inRange(point.restingBase, 20, 150);
  return hr === undefined || base === undefined ? undefined : Math.round(hr - base);
}

/** The reading of one day's resting heart rate against the baseline. '' with no baseline. */
export function restingCompare(point: RecoveryPoint): string {
  const diff = restingDiff(point);
  if (diff === undefined) return '';
  return diff === 0 ? 'same as your normal' : `${Math.abs(diff)} bpm ${diff > 0 ? 'over' : 'under'} your normal`;
}

/** The share of one night's HRV, not clamped. undefined with no HRV or no normal. */
function hrvShare(point: RecoveryPoint): number | undefined {
  const hrv = inRange(point.hrv, 1, 300);
  if (hrv === undefined) return undefined;
  // Normal is the low end of Garmin's balanced range, or the athlete's own median.
  const normal = rangeOf(point)?.low ?? inRange(point.hrvBase, 1, 300);
  return normal === undefined ? undefined : 1 - (normal - hrv) / (normal * READINESS_RULES.hrvDrop);
}

function hrvPart(point: RecoveryPoint): ReadinessPart | null {
  const share = hrvShare(point);
  if (share === undefined) return null;
  return part('hrv', share, `${Math.round(point.hrv as number)} ms, ${hrvCompare(point)}`);
}

/**
 * True when a night's HRV is one to take care with.
 * With Garmin's range: under the low end. With only the median: clearly under it, the point where the
 * HRV part of the readiness score is not 'good' (about 4.5% under). Half of all nights are under a median.
 */
export function hrvCare(point: RecoveryPoint): boolean {
  const hrv = inRange(point.hrv, 1, 300);
  if (hrv === undefined) return false;
  const range = rangeOf(point);
  if (range) return hrv < range.low;
  const share = hrvShare(point);
  return share !== undefined && stateOf(clamp01(share)) !== 'good';
}

function restingPart(point: RecoveryPoint): ReadinessPart | null {
  const hr = inRange(point.restingHr, 20, 150);
  const base = inRange(point.restingBase, 20, 150);
  if (hr === undefined || base === undefined) return null;
  // Lower is better. A value under normal gives 1, not more.
  const share = 1 - (hr - base) / READINESS_RULES.restingOver;
  return part('restingHr', share, `${Math.round(hr)} bpm, ${restingCompare(point)}`);
}

function sleepPart(point: RecoveryPoint): ReadinessPart | null {
  const hours = inRange(point.sleepHours, 0.1, 24);
  if (hours === undefined) return null;
  const watchNeed = inRange(point.sleepNeedHours, 0.1, 24);
  const need = watchNeed ?? READINESS_RULES.sleepNeed;
  const short = need - hours;
  const target = watchNeed === undefined ? `a night of ${one(need)} h` : `the ${one(need)} h your watch says you needed`;
  // The text uses the rounded number, so "0 h short" does not show.
  const text = Math.round(short * 10) > 0 ? `${one(hours)} h, ${one(short)} h short of ${target}` : `${one(hours)} h, enough for ${target}`;
  return part('sleep', 1 - short / READINESS_RULES.sleepShort, text);
}

function batteryPart(point: RecoveryPoint): ReadinessPart | null {
  const high = inRange(point.batteryHigh, 1, 100);
  if (high === undefined) return null;
  return part('battery', high / 100, `high of ${Math.round(high)} out of 100`);
}

/** The share of a form value, 0 to 1. */
export function formShare(form: number): number {
  if (!Number.isFinite(form)) return 0;
  const first = FORM_CURVE[0];
  if (form <= first[0]) return first[1];
  for (let i = 1; i < FORM_CURVE.length; i++) {
    const [x1, y1] = FORM_CURVE[i];
    if (form <= x1) {
      const [x0, y0] = FORM_CURVE[i - 1];
      return y0 + ((form - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return FORM_CURVE[FORM_CURVE.length - 1][1];
}

function formPart(form: number | undefined): ReadinessPart | null {
  if (typeof form !== 'number' || !Number.isFinite(form)) return null;
  // The same words and limits as the Form tile of the Fitness card, plus "very fresh" at the top.
  const word =
    form > 25
      ? 'very fresh: a long easy spell lowers fitness'
      : form > 5
        ? 'fresh'
        : form < -25
          ? 'very loaded'
          : form < -10
            ? 'loaded'
            : 'balanced';
  // "0", not "-0".
  const shown = Math.round(form) || 0;
  return part('form', formShare(form), `${shown > 0 ? '+' : ''}${shown}, ${word}`);
}

/**
 * The readiness of one day. A part is in the list only when its data exists.
 * The score is the weighted mean of the parts times 100. It is null with fewer than two parts.
 */
export function readinessOf(point: RecoveryPoint | undefined, form: number | undefined, date: string): Readiness {
  const row: RecoveryPoint = point && typeof point === 'object' ? point : { date };
  const parts = [hrvPart(row), restingPart(row), sleepPart(row), batteryPart(row), formPart(form)].filter((p): p is ReadinessPart => p !== null);
  if (parts.length < READINESS_RULES.minParts) return { date, score: null, parts };
  let sum = 0;
  let weight = 0;
  for (const p of parts) {
    sum += p.share * READINESS_WEIGHTS[p.key];
    weight += READINESS_WEIGHTS[p.key];
  }
  return { date, score: Math.round((sum / weight) * 100), parts };
}

/** One readiness for each of the last `days` days, today included, oldest first. A day with no data has score null. */
export function readinessSeries(points: RecoveryPoint[], formByDate: Record<string, number>, days: number, today: string): Readiness[] {
  const count = Number.isFinite(days) ? Math.max(0, Math.floor(days)) : 0;
  const byDate = new Map<string, RecoveryPoint>();
  for (const p of Array.isArray(points) ? points : []) {
    if (p && typeof p.date === 'string') byDate.set(p.date, p);
  }
  const forms = formByDate && typeof formByDate === 'object' ? formByDate : {};
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(today, i - (count - 1));
    return readinessOf(byDate.get(date), Object.prototype.hasOwnProperty.call(forms, date) ? forms[date] : undefined, date);
  });
}

export type ReadinessLevel = 'ready' | 'steady' | 'easy';

/** The level of a score: ready at 70 or more, steady from 40, easy under 40. null with no score. */
export function readinessLevel(score: number | null): ReadinessLevel | null {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  return score >= READINESS_RULES.ready ? 'ready' : score >= READINESS_RULES.steady ? 'steady' : 'easy';
}

export const READINESS_WORD: Record<ReadinessLevel, string> = { ready: 'Ready', steady: 'Take it steady', easy: 'Go easy' };

/** The labels of the parts that a readiness does not have, in the order of the list. */
export function missingParts(readiness: Readiness): string[] {
  const have = new Set(readiness.parts.map((p) => p.key));
  return READINESS_KEYS.filter((key) => !have.has(key)).map((key) => READINESS_LABELS[key]);
}

/** The names of the parts inside a sentence. */
const IN_TEXT: Record<ReadinessPart['key'], string> = {
  hrv: 'HRV',
  restingHr: 'resting heart rate',
  sleep: 'sleep',
  battery: 'Body Battery',
  form: 'training form',
};

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** One short text that says which parts are not in the score of a day, and what the athlete can do. '' when all five are in. */
export function missingNote(readiness: Readiness): string {
  const have = new Set(readiness.parts.map((p) => p.key));
  const gone = READINESS_KEYS.filter((key) => !have.has(key));
  if (!gone.length) return '';
  const lines: string[] = [];
  const noNight = gone.includes('hrv') && gone.includes('sleep');
  const watch = gone.filter((key) => key !== 'form' && !(noNight && (key === 'hrv' || key === 'sleep')));
  if (noNight) {
    const from = readiness.parts.map((p) => IN_TEXT[p.key]);
    lines.push(
      from.length
        ? `No HRV or sleep data for this day, so the score comes from ${joinWords(from)} only. Wear your watch at night to add them.`
        : 'No HRV or sleep data for this day. Wear your watch at night to add them.',
    );
    if (watch.length) lines.push(`Also not in the score: ${joinWords(watch.map((key) => IN_TEXT[key]))}.`);
  } else if (watch.length) {
    lines.push(`Not in the score: ${joinWords(watch.map((key) => IN_TEXT[key]))}. The watch gave no value for the day, or there is no normal to compare it with yet.`);
  }
  if (gone.includes('form')) lines.push('Training form is not in the score: the load model needs more history.');
  return lines.join(' ');
}

// ---------------------------------------------------------------------------
// Day series for the HRV and resting heart rate lines.
// ---------------------------------------------------------------------------

export type TrendKey = 'hrv' | 'restingHr';

/** One day of a line chart. `value` is null on a day with no reading: the line has a gap there. */
export type TrendSlot = {
  date: string;
  value: number | null;
  /** The reference of the day for the drawing: the day's own value, or the nearest earlier one (the first one before that). */
  low?: number;
  high?: number;
  base?: number;
  /** The reading in words, for example "52 ms, in your balanced range (45-60 ms)". 'no data' on a day with no reading. */
  text: string;
  /** True when the reading is one to take care with: HRV under Garmin's range or clearly under normal, or resting heart rate 5 or more over normal (rounded, as in the text). */
  care: boolean;
};

/**
 * The days of one signal, oldest first, one slot for each day up to today.
 * The window starts on the first day with a reading, `maxDays` back at most, and has `minDays` days at least.
 * [] when no day in the window has a reading.
 */
export function trendSlots(points: RecoveryPoint[], today: string, key: TrendKey, maxDays = 90, minDays = 14): TrendSlot[] {
  const [min, max] = key === 'hrv' ? [1, 300] : [20, 150];
  const unit = key === 'hrv' ? 'ms' : 'bpm';
  const oldest = addDays(today, -(Math.max(1, Math.floor(maxDays)) - 1));
  const byDate = new Map<string, RecoveryPoint>();
  for (const p of Array.isArray(points) ? points : []) {
    if (p && typeof p.date === 'string' && p.date >= oldest && p.date <= today && inRange(p[key], min, max) !== undefined) byDate.set(p.date, p);
  }
  if (!byDate.size) return [];
  const first = [...byDate.keys()].sort()[0];
  const span = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS) + 1;
  if (!Number.isFinite(span)) return [];
  const count = Math.min(Math.max(span, Math.floor(minDays)), Math.max(1, Math.floor(maxDays)));

  const slots: TrendSlot[] = [];
  let ref: { low?: number; high?: number; base?: number } = {};
  for (let i = 0; i < count; i++) {
    const date = addDays(today, i - (count - 1));
    const point = byDate.get(date);
    if (!point) {
      slots.push({ date, value: null, ...ref, text: 'no data', care: false });
      continue;
    }
    const value = point[key] as number;
    let care = false;
    let compare = '';
    if (key === 'hrv') {
      const range = rangeOf(point);
      const base = inRange(point.hrvBase, 1, 300);
      if (range) ref = { ...ref, low: range.low, high: range.high };
      if (base !== undefined) ref = { ...ref, base };
      care = hrvCare(point);
      compare = hrvCompare(point);
    } else {
      const base = inRange(point.restingBase, 20, 150);
      if (base !== undefined) ref = { ...ref, base };
      // The rounded difference, the same number as in the text.
      care = (restingDiff(point) ?? 0) >= READINESS_RULES.restingRaised;
      compare = restingCompare(point);
    }
    slots.push({ date, value, ...ref, text: `${Math.round(value)} ${unit}${compare ? `, ${compare}` : ''}`, care });
  }
  // The days before the first reference take the first one, so the band and the dashed line start at the left edge.
  const firstRange = slots.find((s) => s.low !== undefined);
  const firstBase = slots.find((s) => s.base !== undefined);
  for (const s of slots) {
    if (firstRange && s.low === undefined) Object.assign(s, { low: firstRange.low, high: firstRange.high });
    if (firstBase && s.base === undefined) s.base = firstBase.base;
  }
  return slots;
}

export type TrendStats = {
  /** Days with a reading. */
  count: number;
  /** The newest reading. null with none. */
  latest: { date: string; value: number } | null;
  /** The mean of the readings of the last 7 days, today included, 1 decimal. null with none. */
  avg7: number | null;
  /** Readings in those 7 days. */
  n7: number;
};

export function trendStats(slots: TrendSlot[]): TrendStats {
  const withValue = slots.filter((s): s is TrendSlot & { value: number } => s.value !== null);
  const week = slots.slice(-7).flatMap((s) => (s.value === null ? [] : [s.value]));
  const newest = withValue[withValue.length - 1];
  return {
    count: withValue.length,
    latest: newest ? { date: newest.date, value: newest.value } : null,
    avg7: week.length ? Math.round((week.reduce((a, b) => a + b, 0) / week.length) * 10) / 10 : null,
    n7: week.length,
  };
}

/**
 * The days in a row, up to the newest reading, on which the resting heart rate is 5 or more over normal.
 * Days with no reading are skipped. 0 when the newest reading is older than 2 days.
 */
export function restingRaisedDays(slots: TrendSlot[]): number {
  let run = 0;
  let gap = 0;
  for (let i = slots.length - 1; i >= 0; i--) {
    const s = slots[i];
    if (s.value === null) {
      gap += 1;
      if (gap > 2) break;
      continue;
    }
    if (!s.care) break;
    run += 1;
    gap = 0;
  }
  return run;
}
