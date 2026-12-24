/**
 * Garmin Connect Personal API: one athlete's own data, read-only.
 * Docs: https://developer.garmin.com/gc-developer-program/personal/personal-api
 * Paths follow Garmin's reference client: https://github.com/garmin/connect-personal-api-python
 */
import type { HrvStatus, RecoveryDay } from '@/lib/recovery-types';

const DEFAULT_BASE_URL = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const TOKEN_REFRESH_WINDOW_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Garmin doesn't publish a limit on date ranges, so short ranges are the safe choice. */
const LIST_BLOCK_DAYS = 28;
const LIST_LIMIT = 100;

export type RunRef = { id: number; date: string; type: string };

let cachedToken: { value: string; expiresAtMs: number; forKey: string } | null = null;

function baseUrl(): string {
  return (process.env.GARMIN_PERSONAL_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '');
}

function apiKey(): string {
  const key = process.env.GARMIN_PERSONAL_API_KEY?.trim();
  if (!key) throw new Error('GARMIN_PERSONAL_API_KEY is not set');
  return key;
}

function jwtExpiryMs(token: string): number {
  const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
  if (typeof payload?.exp !== 'number') throw new Error('Garmin token has no exp claim');
  return payload.exp * 1000;
}

/** Exchange the personal key for a bearer token (24h, no refresh tokens). */
async function getToken(): Promise<string> {
  const key = apiKey();
  if (
    cachedToken?.forKey === key &&
    cachedToken.expiresAtMs - Date.now() > TOKEN_REFRESH_WINDOW_MS
  ) {
    return cachedToken.value;
  }
  const res = await fetch(`${baseUrl()}${TOKEN_PATH}`, {
    method: 'POST',
    headers: { Accept: '*/*', Authorization: `ApiKey ${key}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Garmin token request failed (${res.status})`);
  const value = (await res.text()).trim();
  cachedToken = { value, expiresAtMs: jwtExpiryMs(value), forKey: key };
  return value;
}

async function garminFetch(path: string, accept: string): Promise<Response> {
  const res = await fetch(`${baseUrl()}${path}`, {
    headers: { Accept: accept, Authorization: `Bearer ${await getToken()}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (res.status === 401) cachedToken = null;
  if (!res.ok) throw new Error(`Garmin request failed (${res.status}): ${path}`);
  return res;
}

/** YYYY-MM-DD in the athlete's time zone, so "today" matches their watch. */
function isoDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.GARMIN_TIME_ZONE || 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function daysAgo(days: number): string {
  return isoDate(new Date(Date.now() - days * DAY_MS));
}

function toRunRef(record: unknown): RunRef[] {
  const { activityId, activityType, startTimeLocal, startTimeGMT } = (record ?? {}) as {
    activityId?: unknown;
    activityType?: { typeKey?: unknown };
    startTimeLocal?: unknown;
    startTimeGMT?: unknown;
  };
  const type = activityType?.typeKey;
  const start = startTimeLocal ?? startTimeGMT;
  // Trail, treadmill and track runs all have "run" in their type.
  if (typeof activityId !== 'number' || typeof type !== 'string' || !/run/i.test(type)) return [];
  if (typeof start !== 'string') return [];
  return [{ id: activityId, date: start.slice(0, 10), type }];
}

/** Every run in the last `days` days, newest first. */
export async function listRuns(days: number): Promise<RunRef[]> {
  const runs = new Map<number, RunRef>();
  for (let newest = 0; newest < days; newest += LIST_BLOCK_DAYS) {
    const params = new URLSearchParams({
      start: '0',
      limit: String(LIST_LIMIT),
      startDate: daysAgo(Math.min(newest + LIST_BLOCK_DAYS, days) - 1),
      endDate: daysAgo(newest),
    });
    const res = await garminFetch(
      `/activitylist-service/activities/search/activities?${params}`,
      'application/json'
    );
    const records: unknown = await res.json();
    for (const run of (Array.isArray(records) ? records : []).flatMap(toRunRef)) {
      runs.set(run.id, run);
    }
  }
  return [...runs.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** The original activity file, a ZIP. Garmin's reference client calls this download_activity. */
export async function downloadActivity(activityId: number): Promise<Uint8Array> {
  const res = await garminFetch(
    `/download-service/files/activity/${activityId}`,
    'application/zip, application/x-zip-compressed, application/octet-stream'
  );
  return new Uint8Array(await res.arrayBuffer());
}

/* ---------- Recovery data (HRV, sleep, Body Battery, resting heart rate, stress) ---------- */

/** The sleep path takes 31 days at most. The HRV path gives no limit, so it uses the same blocks. */
const RECOVERY_BLOCK_DAYS = 28;
/** The v2 daily summaries take 1 year at most. */
const SUMMARY_BLOCK_DAYS = 364;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function ymdShift(ymd: string, days: number): string {
  return new Date(Date.parse(ymd + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);
}

function dateBlocks(from: string, to: string, blockDays: number): Array<[string, string]> {
  const blocks: Array<[string, string]> = [];
  for (let start = from; start <= to; start = ymdShift(start, blockDays)) {
    const end = ymdShift(start, blockDays - 1);
    blocks.push([start, end < to ? end : to]);
  }
  return blocks;
}

/**
 * JSON of one recovery path. null = this source has no data (204, 403, 404 or another client error),
 * so the other sources continue. A 401, 429 or 5xx stops the sync.
 */
async function recoveryJson(path: string): Promise<unknown> {
  const res = await fetch(`${baseUrl()}${path}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${await getToken()}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (res.status === 401) {
    cachedToken = null;
    throw new Error('Garmin did not accept the key (401).');
  }
  if (res.status === 429) throw new Error('Garmin rate limit (429). Try again later.');
  if (res.status >= 500) throw new Error(`Garmin is not available (${res.status}).`);
  if (res.status === 204 || !res.ok) return null;
  return res.json().catch(() => null);
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** A real reading: finite and inside the range. Garmin uses negative values (-1, -2) for "no data". */
function reading(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

function ymdOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const ymd = value.slice(0, 10);
  return YMD_RE.test(ymd) ? ymd : undefined;
}

/** Drop the keys with no value. undefined when nothing is left. */
function compact<T extends object>(value: T): T | undefined {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return entries.length ? (Object.fromEntries(entries) as T) : undefined;
}

const HRV_STATUS: Record<string, HrvStatus> = {
  BALANCED: 'balanced',
  UNBALANCED: 'unbalanced',
  LOW: 'low',
  POOR: 'poor',
  NONE: 'none',
};

function hrvOf(row: Record<string, unknown>): RecoveryDay['hrv'] {
  const baseline = obj(row.baseline);
  return compact({
    lastNightAvg: reading(row.lastNightAvg, 1, 400),
    weeklyAvg: reading(row.weeklyAvg, 1, 400),
    // INVALID and unknown words give no status.
    status: typeof row.status === 'string' ? HRV_STATUS[row.status.toUpperCase()] : undefined,
    balancedLow: reading(baseline.balancedLow, 1, 400),
    balancedHigh: reading(baseline.balancedUpper, 1, 400),
  });
}

/** The overall sleep score. The key name is not confirmed, so the search is wide. */
function sleepScoreOf(scores: unknown): number | undefined {
  const map = obj(scores);
  const keys = Object.keys(map);
  const lower = (k: string) => k.toLowerCase();
  const key =
    keys.find((k) => lower(k) === 'overall') ??
    keys.find((k) => lower(k) === 'overallscore') ??
    keys.find((k) => lower(k).includes('overall'));
  if (!key) return undefined;
  const item = map[key];
  return reading(typeof item === 'number' ? item : obj(item).value, 1, 100);
}

/** Garmin's sleep need. The spec gives no unit: Garmin Connect shows minutes, so a value over one day is read as seconds. */
function sleepNeedSec(need: unknown): number | undefined {
  const { actual, baseline } = obj(need);
  const value = reading(actual, 1, 86_400) ?? reading(baseline, 1, 86_400);
  if (value === undefined) return undefined;
  return value <= 1440 ? value * 60 : value;
}

function sleepOf(row: Record<string, unknown>): RecoveryDay['sleep'] {
  const seconds = reading(row.sleepTimeSeconds, 1, 86_400);
  return compact({
    seconds,
    score: sleepScoreOf(row.sleepScores),
    // The parts have no meaning without a total.
    deepSec: seconds === undefined ? undefined : reading(row.deepSleepSeconds, 0, 86_400),
    remSec: seconds === undefined ? undefined : reading(row.remSleepSeconds, 0, 86_400),
    awakeSec: seconds === undefined ? undefined : reading(row.awakeSleepSeconds, 0, 86_400),
    needSec: sleepNeedSec(row.sleepNeed),
  });
}

/**
 * Recovery data for each day from 'from' to 'to' (YYYY-MM-DD, the athlete's calendar days), newest first.
 * A source with no data is left out. A day with no data in any source gets no row.
 */
export async function fetchRecoveryDays(from: string, to: string): Promise<RecoveryDay[]> {
  if (!YMD_RE.test(from) || !YMD_RE.test(to) || from > to) return [];
  const fetchedAt = new Date().toISOString();
  const days = new Map<string, RecoveryDay>();
  const dayOf = (value: unknown): RecoveryDay | null => {
    const date = ymdOf(value);
    if (!date || date < from || date > to) return null;
    let day = days.get(date);
    if (!day) days.set(date, (day = { date }));
    return day;
  };
  const rowsOf = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(obj) : []);

  for (const [start, end] of dateBlocks(from, to, RECOVERY_BLOCK_DAYS)) {
    const body = obj(await recoveryJson(`/hrv-service/hrv/daily/${start}/${end}`));
    for (const row of rowsOf(body.hrvSummaries)) {
      const hrv = hrvOf(row);
      const day = hrv && dayOf(row.calendarDate);
      if (day) day.hrv = hrv;
    }
  }

  for (const [start, end] of dateBlocks(from, to, RECOVERY_BLOCK_DAYS)) {
    const params = new URLSearchParams({ startDate: start, endDate: end });
    const body = await recoveryJson(`/sleep-service/sleep/dailySleepSummariesByDate?${params}`);
    for (const row of rowsOf(body)) {
      const sleep = sleepOf(row);
      const day = sleep && dayOf(row.calendarDate);
      if (day) day.sleep = sleep;
    }
  }

  for (const [start, end] of dateBlocks(from, to, SUMMARY_BLOCK_DAYS)) {
    const params = new URLSearchParams({ startDate: start, endDate: end });
    const body = obj(await recoveryJson(`/usersummary-service/v2/dailysummaries?${params}`));
    for (const row of rowsOf(body.data)) {
      const battery = obj(row.bodyBattery);
      const bodyBattery = compact({
        high: reading(battery.maxValue, 1, 100),
        low: reading(battery.minValue, 1, 100),
        charged: reading(battery.chargedValue, 0, 100),
        drained: reading(battery.drainedValue, 0, 100),
      });
      const restingHr = reading(obj(row.heartRate).restingValue, 20, 150);
      const stressAvg = reading(obj(row.stress).avgLevel, 1, 100);
      if (!bodyBattery && restingHr === undefined && stressAvg === undefined) continue;
      const day = dayOf(row.calendarDate);
      if (!day) continue;
      if (bodyBattery) day.bodyBattery = bodyBattery;
      if (restingHr !== undefined) day.restingHr = restingHr;
      if (stressAvg !== undefined) day.stressAvg = stressAvg;
    }
  }

  // Only the one-day summary has the Body Battery at wake time and the 7-day resting heart rate.
  for (const date of [to, ymdShift(to, -1)]) {
    if (date < from) continue;
    const params = new URLSearchParams({ calendarDate: date });
    const row = obj(await recoveryJson(`/usersummary-service/usersummary/daily?${params}`));
    const one = compact({
      atWake: reading(row.bodyBatteryAtWakeTime, 1, 100),
      high: reading(row.bodyBatteryHighestValue, 1, 100),
      low: reading(row.bodyBatteryLowestValue, 1, 100),
      charged: reading(row.bodyBatteryChargedValue, 0, 100),
      drained: reading(row.bodyBatteryDrainedValue, 0, 100),
    });
    const restingHr = reading(row.restingHeartRate, 20, 150);
    const restingHr7d = reading(row.lastSevenDaysAvgRestingHeartRate, 20, 150);
    const stressAvg = reading(row.averageStressLevel, 1, 100);
    if (!one && restingHr === undefined && restingHr7d === undefined && stressAvg === undefined) continue;
    // The request names the day, so a missing calendarDate in the answer is not a reason to drop it.
    const day = dayOf(ymdOf(row.calendarDate) ?? date);
    if (!day) continue;
    if (one) day.bodyBattery = { ...day.bodyBattery, ...one };
    if (restingHr !== undefined) day.restingHr = restingHr;
    if (restingHr7d !== undefined) day.restingHr7d = restingHr7d;
    if (stressAvg !== undefined) day.stressAvg = stressAvg;
  }

  return [...days.values()]
    .map((day) => ({ ...day, fetchedAt }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/* ---------- Heart-rate zones (for the training-load model) ---------- */

/** The zones of these sports are used, in this order. Other sports are the last choice. */
const ZONE_SPORTS = ['RUNNING', 'DEFAULT'];

/**
 * The lactate threshold heart rate and the maximum heart rate that Garmin uses for the athlete's zones.
 * The answer has one item per sport: running first, then the default zones.
 * null = Garmin has no zones for this key (204, 403, 404). A 401, 429 or 5xx throws.
 * generateDefaults=false: without it Garmin makes default zones for an athlete who set none,
 * and a made-up maximum would then read as the athlete's own.
 */
export async function fetchHeartRateZones(): Promise<{ thresholdHr?: number; maxHr?: number } | null> {
  const body = await recoveryJson('/biometric-service/heartRateZones/v2?generateDefaults=false');
  if (body === null || body === undefined) return null;
  // The spec gives an array. One object alone is read as a list of one item.
  const rows = (Array.isArray(body) ? body : [body]).map(obj);
  const rank = (row: Record<string, unknown>) => {
    const i = ZONE_SPORTS.indexOf(typeof row.sport === 'string' ? row.sport.toUpperCase() : '');
    return i < 0 ? ZONE_SPORTS.length : i;
  };
  const ordered = [...rows].sort((a, b) => rank(a) - rank(b));
  const firstOf = (key: string) => {
    for (const row of ordered) {
      const value = reading(row[key], 100, 220);
      if (value !== undefined) return value;
    }
    return undefined;
  };
  return (
    compact({
      thresholdHr: firstOf('lactateThresholdHeartRateUsed'),
      maxHr: firstOf('maxHeartRateUsed'),
    }) ?? null
  );
}
