/**
 * Rule-based reading of the Garmin recovery data. Pure and client-safe: no I/O, no AI.
 * The levels are training guidance from the athlete's own numbers, not a medical opinion.
 */
import {
  RECOVERY_LIMITS,
  RECOVERY_SOURCE_KEYS,
  type RecoveryAnswerInfo,
  type RecoveryAssessment,
  type RecoveryDay,
  type RecoveryDaytime,
  type RecoveryLevel,
  type RecoverySignal,
  type RecoverySourceKey,
  type RecoverySources,
} from '@/lib/recovery-types';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A personal baseline needs this many days of the signal. */
const MIN_BASELINE_DAYS = 7;

const RULES = {
  hrvAmberDrop: 0.1,
  hrvRedDrop: 0.2,
  sleepAmberSec: 6 * 3600,
  sleepRedSec: 5 * 3600,
  sleepAmberScore: 60,
  sleepRedScore: 45,
  sleepNeedShare: 0.85,
  batteryAmber: 50,
  batteryRed: 30,
  restingHrAmber: 5,
  restingHrRed: 8,
  stressAmber: 50,
} as const;

const LABELS: Record<RecoverySignal['key'], string> = {
  hrv: 'HRV',
  sleep: 'sleep',
  bodyBattery: 'Body Battery at wake',
  restingHr: 'resting heart rate',
  stress: 'stress',
};

const ADVICE: Record<Exclude<RecoveryLevel, 'unknown'>, string> = {
  green: 'train as planned',
  amber: 'keep the session, lower the intensity',
  red: 'make today easy or rest',
};

function shift(ymd: string, days: number): string {
  return new Date(Date.parse(ymd + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median of one signal over the baseline days before 'date'. undefined when there are too few days. */
function baseline(days: RecoveryDay[], date: string, pick: (day: RecoveryDay) => number | undefined): number | undefined {
  const from = shift(date, -RECOVERY_LIMITS.baselineDays);
  const values: number[] = [];
  for (const day of days) {
    if (day.date >= date || day.date < from) continue;
    const value = pick(day);
    if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
  }
  return values.length >= MIN_BASELINE_DAYS ? median(values) : undefined;
}

/** "6 h 10 min", "45 min", "7 h". */
export function formatSleep(seconds: number): string {
  const total = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) / 60));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!hours) return `${minutes} min`;
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

function signed(value: number, unit: string): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? '+' : ''}${rounded}${unit}`;
}

function worse(a: RecoveryLevel, b: RecoveryLevel): RecoveryLevel {
  const rank: Record<RecoveryLevel, number> = { unknown: 0, green: 1, amber: 2, red: 3 };
  return rank[b] > rank[a] ? b : a;
}

function hrvSignal(day: RecoveryDay, days: RecoveryDay[]): RecoverySignal | null {
  const hrv = day.hrv;
  if (!hrv) return null;
  const status = hrv.status && hrv.status !== 'none' ? hrv.status : undefined;
  const shown = hrv.lastNightAvg ?? hrv.weeklyAvg;
  if (shown === undefined && !status) return null;
  const value = shown === undefined ? (status as string) : `${Math.round(shown)} ms`;

  if (status) {
    const level: RecoveryLevel = status === 'balanced' ? 'green' : status === 'unbalanced' ? 'amber' : 'red';
    const range =
      hrv.balancedLow !== undefined && hrv.balancedHigh !== undefined
        ? `, balanced range ${hrv.balancedLow}-${hrv.balancedHigh} ms`
        : '';
    return { key: 'hrv', value, compare: shown === undefined ? undefined : status + range, level };
  }

  const base = hrv.lastNightAvg === undefined ? undefined : baseline(days, day.date, (d) => d.hrv?.lastNightAvg);
  if (hrv.lastNightAvg === undefined || !base) return { key: 'hrv', value, level: 'unknown' };
  const change = (hrv.lastNightAvg - base) / base;
  const level: RecoveryLevel =
    change < -RULES.hrvRedDrop ? 'red' : change < -RULES.hrvAmberDrop ? 'amber' : 'green';
  return { key: 'hrv', value, compare: `${signed(change * 100, '%')} vs ${RECOVERY_LIMITS.baselineDays}-day`, level };
}

function sleepSignal(day: RecoveryDay): RecoverySignal | null {
  const sleep = day.sleep;
  if (!sleep || (sleep.seconds === undefined && sleep.score === undefined)) return null;
  const { seconds, score, needSec } = sleep;
  let level: RecoveryLevel = 'green';
  if (seconds !== undefined) {
    if (seconds < RULES.sleepRedSec) level = 'red';
    else if (seconds < RULES.sleepAmberSec) level = 'amber';
  }
  if (score !== undefined) {
    if (score < RULES.sleepRedScore) level = worse(level, 'red');
    else if (score < RULES.sleepAmberScore) level = worse(level, 'amber');
  }
  const needShare = seconds !== undefined && needSec ? seconds / needSec : undefined;
  if (needShare !== undefined && needShare < RULES.sleepNeedShare) level = worse(level, 'amber');

  const notes: string[] = [];
  if (seconds !== undefined && score !== undefined) notes.push(`score ${Math.round(score)}`);
  if (needShare !== undefined) notes.push(`${Math.round(needShare * 100)}% of sleep need`);
  return {
    key: 'sleep',
    value: seconds !== undefined ? formatSleep(seconds) : `score ${Math.round(score as number)}`,
    compare: notes.length ? notes.join(', ') : undefined,
    level,
  };
}

function batterySignal(day: RecoveryDay): RecoverySignal | null {
  const atWake = day.bodyBattery?.atWake;
  if (atWake === undefined) return null;
  const level: RecoveryLevel = atWake < RULES.batteryRed ? 'red' : atWake < RULES.batteryAmber ? 'amber' : 'green';
  return { key: 'bodyBattery', value: String(Math.round(atWake)), level };
}

/** current: the row is the day in progress. Its resting heart rate can still change, so alone it is never red. */
function restingHrSignal(day: RecoveryDay, days: RecoveryDay[], current: boolean): RecoverySignal | null {
  if (day.restingHr === undefined) return null;
  const value = `${Math.round(day.restingHr)} bpm`;
  const personal = day.restingHr7d === undefined ? baseline(days, day.date, (d) => d.restingHr) : undefined;
  const base = day.restingHr7d ?? personal;
  if (base === undefined) return { key: 'restingHr', value, level: 'unknown' };
  const diff = day.restingHr - base;
  const level: RecoveryLevel =
    diff >= RULES.restingHrRed && !current ? 'red' : diff >= RULES.restingHrAmber ? 'amber' : 'green';
  const window = day.restingHr7d !== undefined ? '7-day' : `${RECOVERY_LIMITS.baselineDays}-day`;
  return { key: 'restingHr', value, compare: `${signed(diff, ' bpm')} vs ${window}`, level };
}

function stressSignal(day: RecoveryDay): RecoverySignal | null {
  if (day.stressAvg === undefined) return null;
  // Stress alone is never red.
  const level: RecoveryLevel = day.stressAvg >= RULES.stressAmber ? 'amber' : 'green';
  return { key: 'stress', value: String(Math.round(day.stressAvg)), compare: 'day average, 0-100', level };
}

/**
 * current: the row is the day in progress. Its resting heart rate and stress are part-day values until the day ends.
 * With no night data they give no signal. With night data the resting heart rate stays, at amber at most.
 */
function signalsOf(day: RecoveryDay, days: RecoveryDay[], current: boolean): RecoverySignal[] {
  const partDay = current && !hasNight(day);
  return [
    hrvSignal(day, days),
    sleepSignal(day),
    batterySignal(day),
    partDay ? null : restingHrSignal(day, days, current),
    partDay ? null : stressSignal(day),
  ].filter((signal): signal is RecoverySignal => signal !== null);
}

/** The signals of the night. The day summaries (resting heart rate, stress) exist before the watch has the night. */
const NIGHT_SIGNALS: RecoverySignal['key'][] = ['hrv', 'sleep', 'bodyBattery'];

function hasNight(day: RecoveryDay): boolean {
  const hrv = day.hrv;
  return (
    hrv?.lastNightAvg !== undefined ||
    (!!hrv?.status && hrv.status !== 'none') ||
    day.sleep?.seconds !== undefined ||
    day.sleep?.score !== undefined ||
    day.bodyBattery?.atWake !== undefined
  );
}

/** The values of the day: they arrive with no watch on the wrist at night. */
function hasDaytime(day: RecoveryDay): boolean {
  return (
    day.restingHr !== undefined ||
    day.stressAvg !== undefined ||
    day.bodyBattery?.high !== undefined ||
    day.bodyBattery?.low !== undefined
  );
}

/** The summary of the "daytime data only" state. The notes and the page use the same text. */
export const NO_NIGHT_SUMMARY =
  'Your watch sent no sleep or HRV data for the last nights. Wear it at night to get a recovery reading.';

/**
 * True when the newest days (today and the days before it, RECOVERY_LIMITS.noNightDays in all) have no night data,
 * and one complete day of them has daytime data. Today's part-day values alone do not count.
 */
function noNightData(date: string, rows: RecoveryDay[]): boolean {
  const from = shift(date, -(RECOVERY_LIMITS.noNightDays - 1));
  const newest = rows.filter((d) => d.date >= from && d.date <= date);
  return !newest.some(hasNight) && newest.some((d) => d.date < date && hasDaytime(d));
}

function overallLevel(signals: RecoverySignal[]): RecoveryLevel {
  const known = signals.filter((s) => s.level !== 'unknown');
  // Resting heart rate and a part-day stress value alone are not a recovery reading.
  if (known.length < 2 || !known.some((s) => NIGHT_SIGNALS.includes(s.key))) return 'unknown';
  const reds = known.filter((s) => s.level === 'red').length;
  const ambers = known.filter((s) => s.level === 'amber').length;
  const hrvRed = known.some((s) => s.key === 'hrv' && s.level === 'red');
  if (reds >= 2 || (hrvRed && ambers >= 1)) return 'red';
  if (reds === 1 || ambers >= 2) return 'amber';
  return 'green';
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

function describe(signal: RecoverySignal): string {
  const label = LABELS[signal.key];
  // An HRV with only a status word reads "HRV low", not "HRV low (low)".
  return `${label} ${signal.value}${signal.compare && signal.key !== 'stress' ? ` (${signal.compare})` : ''}`;
}

function summaryOf(level: RecoveryLevel, signals: RecoverySignal[], stale: boolean): string {
  if (level === 'unknown') {
    return 'There is not enough watch data for today to read your recovery.';
  }
  const tail = stale ? ' (from yesterday: the watch has no night data for today yet)' : '';
  const known = signals.filter((s) => s.level !== 'unknown');
  if (level === 'green') {
    const names = joinWords(known.filter((s) => s.level === 'green').map((s) => LABELS[s.key]));
    const one = known.filter((s) => s.level === 'green').length === 1;
    const watch = known.find((s) => s.level === 'amber');
    const note = watch ? `, with ${describe(watch)} to watch` : '';
    return `${cap(names)} ${one ? 'is' : 'are'} in your normal range${note}: ${ADVICE.green}${tail}.`;
  }
  // The red signals first; three at most, so the sentence stays short.
  const deciding = [...known.filter((s) => s.level === 'red'), ...known.filter((s) => s.level === 'amber')].slice(0, 3);
  const verb = deciding.length === 1 ? 'is' : 'are';
  return `${cap(joinWords(deciding.map(describe)))} ${verb} outside your normal range: ${ADVICE[level]}${tail}.`;
}

function cap(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/**
 * Read one day against the athlete's own baselines. 'date' is the athlete's current day.
 * Uses yesterday's row (stale) when today's row is missing, or when it has no night data yet
 * (the watch synced before it had the night's sleep and HRV). Yesterday's row is a full day, so its values are final.
 * Today's row with no night data gives no resting heart rate or stress signal: those are part-day values.
 * When none of the newest days has night data but the watch sends daytime data, the result has noNightData:
 * level 'unknown', no signals. See daytimeView for the values of that state.
 */
export function assessRecovery(date: string, days: RecoveryDay[]): RecoveryAssessment {
  const rows = Array.isArray(days) ? days.filter((d) => d && typeof d.date === 'string') : [];
  // Daytime data with no night data is not a reading: no signals, so no level and no advice come from it.
  if (noNightData(date, rows)) {
    return { date, level: 'unknown', signals: [], summary: NO_NIGHT_SUMMARY, noNightData: true };
  }
  const exact = rows.find((d) => d.date === date);
  const before = rows.find((d) => d.date === shift(date, -1));
  const row = exact && hasNight(exact) ? exact : before ?? exact;
  if (!row) {
    return { date, level: 'unknown', signals: [], summary: summaryOf('unknown', [], false) };
  }
  const stale = row !== exact;
  const signals = signalsOf(row, rows, !stale);
  const level = overallLevel(signals);
  return {
    date: row.date,
    level,
    signals,
    summary: summaryOf(level, signals, stale),
    ...(stale ? { stale: true } : {}),
  };
}

/** Days before 'date' that daytimeView looks at, and the days of its resting heart rate trend. */
const DAYTIME_DAYS = 7;

function whole(value: number | undefined, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? Math.round(value) : undefined;
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * True when the row was read after its day ended, so its daytime values are final.
 * A row that the last sync read during its own day has part-day values, also when that day is now in the past.
 * Rows from before 'fetchedOn' have only the fetch time: the fetch must be after the end of the day in every time zone.
 */
function readAfterDay(day: RecoveryDay): boolean {
  if (typeof day.fetchedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day.fetchedOn)) return day.fetchedOn > day.date;
  const at = Date.parse(day.fetchedAt ?? '');
  const start = Date.parse(`${day.date}T00:00:00Z`);
  return Number.isFinite(at) && Number.isFinite(start) && at >= start + 36 * HOUR_MS;
}

/**
 * The daytime values of the newest complete day: a day before 'date' that was read after it ended
 * (today's values, and the values of a day that was read during that day, are part-day values),
 * 7 days back at most. undefined when no such day has daytime data.
 * Information only: these values give no level and no advice.
 */
export function daytimeView(date: string, days: RecoveryDay[]): RecoveryDaytime | undefined {
  const rows = Array.isArray(days) ? days.filter((d) => d && typeof d.date === 'string') : [];
  const oldest = shift(date, -DAYTIME_DAYS);
  const day = rows
    .filter((d) => d.date < date && d.date >= oldest && hasDaytime(d) && readAfterDay(d))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!day) return undefined;

  const view: RecoveryDaytime = { date: day.date, restingHrTrend: [] };
  const restingHr = whole(day.restingHr, 20, 150);
  if (restingHr !== undefined) {
    view.restingHr = restingHr;
    const base = baseline(rows, day.date, (d) => d.restingHr);
    if (base !== undefined) {
      // "0", not "-0".
      view.restingHrDiff = Math.round((day.restingHr as number) - base) || 0;
      view.restingHrCompare =
        view.restingHrDiff === 0
          ? `same as your ${RECOVERY_LIMITS.baselineDays}-day median`
          : `${signed(view.restingHrDiff, '')} vs your ${RECOVERY_LIMITS.baselineDays}-day median`;
    }
  }
  const stressAvg = whole(day.stressAvg, 1, 100);
  if (stressAvg !== undefined) view.stressAvg = stressAvg;
  const high = whole(day.bodyBattery?.high, 1, 100);
  const low = whole(day.bodyBattery?.low, 1, 100);
  if (high !== undefined) view.bodyBatteryHigh = high;
  if (low !== undefined) view.bodyBatteryLow = low;

  const trendFrom = shift(day.date, -(DAYTIME_DAYS - 1));
  view.restingHrTrend = rows
    .filter((d) => d.date >= trendFrom && d.date <= day.date)
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((d) => {
      const value = whole(d.restingHr, 20, 150);
      return value === undefined ? [] : [{ date: d.date, value }];
    });
  return view;
}

/**
 * The daytime view as lines for an AI prompt: a head line that says what the values are not, then one line of values.
 * '' when the view has no value.
 */
export function daytimeLines(view: RecoveryDaytime | undefined): string {
  if (!view) return '';
  const parts: string[] = [];
  if (view.restingHr !== undefined) {
    parts.push(`resting heart rate ${view.restingHr} bpm${view.restingHrCompare ? ` (${view.restingHrCompare})` : ''}`);
  }
  if (view.stressAvg !== undefined) parts.push(`average stress ${view.stressAvg} of 100`);
  if (view.bodyBatteryHigh !== undefined && view.bodyBatteryLow !== undefined) {
    parts.push(`Body Battery from ${view.bodyBatteryLow} to ${view.bodyBatteryHigh}`);
  } else if (view.bodyBatteryHigh !== undefined) parts.push(`Body Battery high ${view.bodyBatteryHigh}`);
  else if (view.bodyBatteryLow !== undefined) parts.push(`Body Battery low ${view.bodyBatteryLow}`);
  if (!parts.length) return '';
  return ['Daytime watch data (no sleep or HRV data; not a readiness reading):', `- ${view.date}, a complete day: ${parts.join(', ')}`].join('\n');
}

/** partDay: the day in progress with no night data. Its resting heart rate and stress are not final, so they stay out. */
function dayLine(day: RecoveryDay, partDay = false): string {
  const parts: string[] = [];
  const hrv = day.hrv;
  if (hrv?.lastNightAvg !== undefined || (hrv?.status && hrv.status !== 'none')) {
    const status = hrv.status && hrv.status !== 'none' ? hrv.status : '';
    const ms = hrv.lastNightAvg !== undefined ? `${Math.round(hrv.lastNightAvg)} ms` : '';
    parts.push(`HRV ${ms}${ms && status ? ` (${status})` : status}`);
  }
  const sleep = day.sleep;
  if (sleep?.seconds !== undefined) {
    parts.push(`sleep ${formatSleep(sleep.seconds)}${sleep.score !== undefined ? ` (score ${Math.round(sleep.score)})` : ''}`);
  } else if (sleep?.score !== undefined) {
    parts.push(`sleep score ${Math.round(sleep.score)}`);
  }
  const battery = day.bodyBattery;
  if (battery?.atWake !== undefined) parts.push(`Body Battery at wake ${Math.round(battery.atWake)}`);
  else if (battery?.high !== undefined) parts.push(`Body Battery high ${Math.round(battery.high)}`);
  if (!partDay && day.restingHr !== undefined) parts.push(`resting HR ${Math.round(day.restingHr)}`);
  if (!partDay && day.stressAvg !== undefined) parts.push(`stress ${Math.round(day.stressAvg)}`);
  return parts.length ? `${day.date}: ${parts.join(', ')}` : '';
}

/**
 * A compact text block for an AI prompt: today's signals with the baseline comparisons,
 * then one line for each recent day (newest first). '' when there is no data.
 * The line of the day in progress has no resting heart rate or stress while that day has no night data.
 */
export function recoveryLines(days: RecoveryDay[], assessment?: RecoveryAssessment, maxDays = 7): string {
  const lines: string[] = [];

  if (assessment && assessment.signals.length) {
    const when = assessment.stale ? `${assessment.date}, the newest day with data (no data for today yet)` : assessment.date;
    lines.push(`Today's reading (${when}): ${assessment.level.toUpperCase()}. ${assessment.summary}`);
    for (const signal of assessment.signals) {
      const compare = signal.compare ? ` (${signal.compare})` : '';
      const level = signal.level === 'unknown' ? 'no baseline yet' : signal.level;
      lines.push(`- ${cap(LABELS[signal.key])}: ${signal.value}${compare} -> ${level}`);
    }
  }

  // A stale reading is yesterday's row, so the day in progress is the day after it.
  const today = assessment ? (assessment.stale ? shift(assessment.date, 1) : assessment.date) : undefined;
  const recent = (Array.isArray(days) ? [...days] : [])
    .filter((d) => d && typeof d.date === 'string')
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, Math.max(0, maxDays))
    .map((d) => dayLine(d, d.date === today && !hasNight(d)))
    .filter(Boolean);
  if (recent.length) lines.push('Recent days (newest first):', ...recent);

  if (!lines.length) return '';
  return ["=== RECOVERY (from the athlete's own watch; one input, not an order) ===", ...lines].join('\n');
}

const SOURCE_LABELS: Record<RecoverySourceKey, string> = {
  hrv: 'HRV',
  sleep: 'Sleep',
  summaryRange: 'Daily summaries',
  summaryDay: 'Day summary',
};

function nameList(names: unknown): string {
  if (!Array.isArray(names)) return '';
  return names
    .filter((name): name is string => typeof name === 'string')
    .slice(0, RECOVERY_LIMITS.diagnosticNames)
    .join(', ');
}

/** "200, 0 rows, 3 dropped: no sleep time (sleepTimeSeconds: null) (keys: (array of 3))", "403", "no answer". */
function answerText(info: RecoveryAnswerInfo): string {
  const status = typeof info.status === 'number' && Number.isFinite(info.status) ? info.status : 0;
  if (!status) return 'no answer';
  const rows = typeof info.rows === 'number' && Number.isFinite(info.rows) ? info.rows : 0;
  const count = status === 200 || rows > 0 ? `, ${rows} ${rows === 1 ? 'row' : 'rows'}` : '';
  const keys = nameList(info.keys);
  const rowKeys = nameList(info.rowKeys);
  const names = [keys ? `keys: ${keys}` : '', rowKeys ? `row keys: ${rowKeys}` : ''].filter(Boolean).join('; ');
  const dropped = typeof info.dropped === 'string' ? info.dropped.slice(0, RECOVERY_LIMITS.diagnosticDropped) : '';
  return `${status}${count}${dropped ? `, ${dropped}` : ''}${names ? ` (${names})` : ''}`;
}

/**
 * One short line for each Garmin source of the last sync, for the Connections panel:
 * the HTTP status, the rows, why rows gave no value, and the key names of an answer that gave no rows.
 * [] when no sync stored them.
 */
export function recoverySourceLines(sources: RecoverySources | undefined): string[] {
  if (!sources || typeof sources !== 'object') return [];
  return RECOVERY_SOURCE_KEYS.map((key) => {
    const info = sources[key];
    if (!info || typeof info !== 'object') return `${SOURCE_LABELS[key]}: no request`;
    const oneDay = info.oneDay && typeof info.oneDay === 'object' ? `. One-day path: ${answerText(info.oneDay)}` : '';
    return `${SOURCE_LABELS[key]}: ${answerText(info)}${oneDay}`;
  });
}
