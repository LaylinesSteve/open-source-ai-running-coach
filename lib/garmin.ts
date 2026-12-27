/**
 * Garmin Connect Personal API: one athlete's own data, read-only.
 * Docs: https://developer.garmin.com/gc-developer-program/personal/personal-api
 * Paths follow Garmin's reference client: https://github.com/garmin/connect-personal-api-python
 */
import { createHash } from 'node:crypto';
import {
  RECOVERY_LIMITS,
  type HrvStatus,
  type RecoveryAnswerInfo,
  type RecoveryDay,
  type RecoverySourceInfo,
  type RecoverySourceKey,
  type RecoverySources,
} from '@/lib/recovery-types';
import { openToken } from '@/lib/garmin-oauth';
import { maybeActor } from '@/lib/os-actor';

const DEFAULT_BASE_URL = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const TOKEN_REFRESH_WINDOW_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Garmin doesn't publish a limit on date ranges, so short ranges are the safe choice. */
const LIST_BLOCK_DAYS = 28;
const LIST_LIMIT = 100;

export type RunRef = { id: number; date: string; type: string };

/** One bearer token for each key, by a hash of the key. Each user has a key of their own. */
const tokens = new Map<string, { value: string; expiresAtMs: number }>();
const TOKENS_MAX = 200;
const keyMark = (key: string) => createHash('sha256').update(key).digest('hex');

function baseUrl(): string {
  return (process.env.GARMIN_PERSONAL_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '');
}

/**
 * The key of the caller. A signed-in user of the Athlete OS has a key of their own, and never gets the key from env:
 * that key is the watch of the owner of the site. Code outside the OS (the running form tool) uses the env key.
 */
function apiKey(): string {
  const actor = maybeActor();
  if (actor?.kind === 'user') {
    if (!actor.garminKey) throw new Error('Garmin is not connected');
    try {
      return openToken(actor.garminKey);
    } catch {
      // The seal secret of the site changed. The text goes to the user, so it says what to do.
      throw new Error('Your Garmin key cannot be read. Replace the key in Connections.');
    }
  }
  const key = process.env.GARMIN_PERSONAL_API_KEY?.trim();
  if (!key) throw new Error('GARMIN_PERSONAL_API_KEY is not set');
  return key;
}

/** The time zone of the caller's watch days. */
function watchZone(): string {
  const actor = maybeActor();
  if (actor?.kind === 'user') return actor.timeZone || 'UTC';
  return process.env.GARMIN_TIME_ZONE || 'UTC';
}

/**
 * Tests a key that a user typed: Garmin gives a token for a good key.
 * 'ok', 'refused' (Garmin does not know the key) or 'error' (Garmin did not answer). The key is not stored here.
 */
export async function checkGarminKey(key: string): Promise<'ok' | 'refused' | 'error'> {
  try {
    const res = await fetch(`${baseUrl()}${TOKEN_PATH}`, {
      method: 'POST',
      headers: { Accept: '*/*', Authorization: `ApiKey ${key}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (res.status === 401 || res.status === 403) return 'refused';
    if (!res.ok) return 'error';
    jwtExpiryMs((await res.text()).trim());
    return 'ok';
  } catch {
    return 'error';
  }
}

function jwtExpiryMs(token: string): number {
  const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
  if (typeof payload?.exp !== 'number') throw new Error('Garmin token has no exp claim');
  return payload.exp * 1000;
}

/** Exchange the personal key for a bearer token (24h, no refresh tokens). */
async function getToken(): Promise<string> {
  const key = apiKey();
  const mark = keyMark(key);
  const cached = tokens.get(mark);
  if (cached && cached.expiresAtMs - Date.now() > TOKEN_REFRESH_WINDOW_MS) return cached.value;
  const res = await fetch(`${baseUrl()}${TOKEN_PATH}`, {
    method: 'POST',
    headers: { Accept: '*/*', Authorization: `ApiKey ${key}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Garmin token request failed (${res.status})`);
  const value = (await res.text()).trim();
  if (tokens.size >= TOKENS_MAX) tokens.clear();
  tokens.set(mark, { value, expiresAtMs: jwtExpiryMs(value) });
  return value;
}

async function garminFetch(path: string, accept: string): Promise<Response> {
  const res = await fetch(`${baseUrl()}${path}`, {
    headers: { Accept: accept, Authorization: `Bearer ${await getToken()}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (res.status === 401) {
    try {
      tokens.delete(keyMark(apiKey()));
    } catch {
      // No key: nothing is cached for it.
    }
  }
  if (!res.ok) throw new Error(`Garmin request failed (${res.status}): ${path}`);
  return res;
}

/** YYYY-MM-DD in the athlete's time zone, so "today" matches their watch. */
function isoDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: watchZone(),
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

/** A 401, 429 or 5xx stops the sync. Each other status means that this source has no data. */
function stopError(status: number): Error | null {
  if (status === 401) return new Error('Garmin did not accept the key (401).');
  if (status === 429) return new Error('Garmin rate limit (429). Try again later.');
  if (status >= 500) return new Error(`Garmin is not available (${status}).`);
  return null;
}

/**
 * One GET of a recovery path. hasBody is true for a 2xx answer that is not 204; body is then its JSON,
 * or undefined when the text is not JSON. A network error or a timeout throws.
 */
async function recoveryGet(path: string): Promise<{ status: number; hasBody: boolean; body: unknown }> {
  const res = await fetch(`${baseUrl()}${path}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${await getToken()}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (res.status === 401) {
    try {
      tokens.delete(keyMark(apiKey()));
    } catch {
      // No key: nothing is cached for it.
    }
  }
  if (res.status === 204 || !res.ok) {
    await res.body?.cancel().catch(() => {});
    return { status: res.status, hasBody: false, body: null };
  }
  return { status: res.status, hasBody: true, body: await res.json().catch(() => undefined) };
}

/**
 * JSON of one recovery path. null = this source has no data (204, 403, 404 or another client error),
 * so the other sources continue. A 401, 429 or 5xx stops the sync.
 */
async function recoveryJson(path: string): Promise<unknown> {
  const answer = await recoveryGet(path);
  const stop = stopError(answer.status);
  if (stop) throw stop;
  return answer.body ?? null;
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** A real reading: finite and inside the range. Garmin uses negative values (-1, -2) for "no data". */
function reading(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const STAMP_MIN_MS = Date.UTC(2000, 0, 1);
const STAMP_MAX_MS = Date.UTC(2100, 0, 1);

/** The UTC day of an epoch number, in seconds or milliseconds. */
function epochDay(value: number): string | undefined {
  if (!Number.isFinite(value)) return undefined;
  // A value this small is in seconds.
  const ms = value < 1e11 ? value * 1000 : value;
  return ms < STAMP_MIN_MS || ms > STAMP_MAX_MS ? undefined : new Date(ms).toISOString().slice(0, 10);
}

/** A day from its parts. undefined when the parts are not a real date. */
function partsDay(year: unknown, month: unknown, day: unknown): string | undefined {
  if (typeof year !== 'number' || typeof month !== 'number' || typeof day !== 'number') return undefined;
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return undefined;
  if (year < 2000 || year >= 2100 || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  // The 31st of a short month moves to the next month: that is not a date.
  return date.getUTCMonth() === month - 1 ? date.toISOString().slice(0, 10) : undefined;
}

/**
 * A calendar day in one of the shapes that Garmin can send: 'YYYY-MM-DD' text (a time after it is ignored),
 * an epoch number or its text (seconds or milliseconds, read in UTC), a [year, month, day] list,
 * or an object { year, month | monthValue, day | dayOfMonth }.
 */
function ymdOf(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const text = value.trim();
    const ymd = text.slice(0, 10);
    if (YMD_RE.test(ymd)) return ymd;
    return /^\d{10,13}$/.test(text) ? epochDay(Number(text)) : undefined;
  }
  if (typeof value === 'number') return epochDay(value);
  if (Array.isArray(value)) return partsDay(value[0], value[1], value[2]);
  if (isRow(value)) {
    // A serialized Java date has the month as a word under 'month' and as a number under 'monthValue'.
    const month = typeof value.monthValue === 'number' ? value.monthValue : value.month;
    return partsDay(value.year, month, value.dayOfMonth ?? value.day);
  }
  return undefined;
}

/** The type of a value for the diagnostics. Never the value. */
function kindOf(value: unknown): string {
  if (value === undefined) return 'missing';
  if (value === null) return 'null';
  return Array.isArray(value) ? 'array' : typeof value;
}

/** The type of a field that gave no reading. A number here did not pass the range check. */
function noReadingKind(value: unknown): string {
  return typeof value === 'number' ? 'number out of range' : kindOf(value);
}

/** Reasons why rows of one source gave no value, with a count for each. */
type Drops = Map<string, number>;

function noteDrop(drops: Drops, reason: string): void {
  drops.set(reason, (drops.get(reason) ?? 0) + 1);
}

/** "3 dropped: no sleep time (sleepTimeSeconds: null)". With two or more reasons each has its count. */
function droppedText(drops: Drops): string | undefined {
  let total = 0;
  for (const count of drops.values()) total += count;
  if (!total) return undefined;
  const reasons = [...drops].map(([reason, count]) => (drops.size === 1 ? reason : `${count} ${reason}`));
  return `${total} dropped: ${reasons.join('; ')}`.slice(0, RECOVERY_LIMITS.diagnosticDropped);
}

/**
 * The rows of an answer. The body is a list, or an object that holds the list (or one row) under one of listKeys.
 * A body with none of these keys is one row itself: the one-day paths answer this way.
 */
function rowsOf(body: unknown, listKeys: string[]): Row[] {
  if (Array.isArray(body)) return body.filter(isRow);
  if (!isRow(body)) return [];
  for (const key of listKeys) {
    const value = body[key];
    if (Array.isArray(value)) return value.filter(isRow);
    if (isRow(value)) return [value];
  }
  return [body];
}

/**
 * The calendar day of a Garmin timestamp: epoch milliseconds, or ISO text with no zone.
 * A local stamp has the wall time in it, so no time zone applies. A GMT stamp is read in GARMIN_TIME_ZONE.
 */
function stampDay(value: unknown, local: boolean): string | undefined {
  let ms: number | undefined;
  if (typeof value === 'number') {
    ms = value;
  } else if (typeof value === 'string') {
    const text = value.trim();
    if (/^\d{10,13}$/.test(text)) ms = Number(text);
    else if (local) return ymdOf(text);
    else ms = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}Z`);
  }
  if (ms === undefined || !Number.isFinite(ms)) return undefined;
  // A value this small is in seconds.
  if (ms < 1e11) ms *= 1000;
  if (ms < STAMP_MIN_MS || ms > STAMP_MAX_MS) return undefined;
  const date = new Date(ms);
  return local ? date.toISOString().slice(0, 10) : isoDate(date);
}

/** The day of a sleep row: the day the athlete woke up. */
function sleepDayOf(row: Row): string | undefined {
  return (
    ymdOf(row.calendarDate) ??
    ymdOf(row.sleepDate) ??
    stampDay(row.sleepEndTimestampLocal, true) ??
    stampDay(row.sleepEndTimestampGMT, false)
  );
}

function cleanName(key: string): string {
  return key.replace(/[^\w.$-]/g, '').slice(0, 40) || '(name)';
}

/** The first row of an answer: the first item of a list, or the first object or list item that the body holds. */
function firstRowOf(body: unknown): Row | null {
  if (Array.isArray(body)) return isRow(body[0]) ? body[0] : null;
  for (const value of Object.values(obj(body))) {
    if (isRow(value)) return value;
    if (Array.isArray(value) && isRow(value[0])) return value[0];
  }
  return null;
}

/**
 * The key names of an answer that gave no rows, so the owner can see which shape Garmin sent.
 * Names only: no value of the answer goes into the result.
 */
function keyNames(body: unknown): Pick<RecoveryAnswerInfo, 'keys' | 'rowKeys'> {
  const max = RECOVERY_LIMITS.diagnosticNames;
  if (body === undefined) return { keys: ['(not JSON)'] };
  if (body === null || typeof body !== 'object') return { keys: [`(${body === null ? 'null' : typeof body})`] };
  const names = Array.isArray(body) ? [`(array of ${body.length})`] : Object.keys(body).slice(0, max).map(cleanName);
  const keys = names.length ? names : ['(empty object)'];
  const row = firstRowOf(body);
  const rowKeys = row ? Object.keys(row).slice(0, Math.max(0, max - keys.length)).map(cleanName) : [];
  return { keys, ...(rowKeys.length ? { rowKeys } : {}) };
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

/**
 * The sleep of one row. undefined when the row has no sleep time: Garmin sends a row with only a sleep need
 * for a night that the watch did not record, and that is not a night of sleep.
 */
function sleepOf(row: Record<string, unknown>): RecoveryDay['sleep'] {
  const seconds = reading(row.sleepTimeSeconds, 1, 86_400);
  if (seconds === undefined) return undefined;
  return compact({
    seconds,
    score: sleepScoreOf(row.sleepScores),
    deepSec: reading(row.deepSleepSeconds, 0, 86_400),
    remSec: reading(row.remSleepSeconds, 0, 86_400),
    awakeSec: reading(row.awakeSleepSeconds, 0, 86_400),
    needSec: sleepNeedSec(row.sleepNeed),
  });
}

/** Keys that can hold the row list of an answer. The spec gives a plain shape for each path; the other names are read in case the live answer wraps it. */
const HRV_LIST_KEYS = ['hrvSummaries', 'data'];
const SLEEP_LIST_KEYS = ['sleepSummaries', 'dailySleepSummaries', 'data', 'dailySleepDTO'];
const SUMMARY_LIST_KEYS = ['data'];

/**
 * Recovery data for each day from 'from' to 'to' (YYYY-MM-DD, the athlete's calendar days), newest first.
 * A source with no data is left out. A day with no data in any source gets no row.
 * 'report' gets what each source answered: status, rows, the key names of an answer with no rows,
 * and why rows gave no value (reasons and value types, never values).
 * It is filled as the requests go, so it is of use after a throw too.
 */
export async function fetchRecoveryDays(from: string, to: string, report: RecoverySources = {}): Promise<RecoveryDay[]> {
  if (!YMD_RE.test(from) || !YMD_RE.test(to) || from > to) return [];
  // The token first, so a key that Garmin refuses does not count as an answer of the HRV source.
  await getToken();
  const fetchedAt = new Date().toISOString();
  const days = new Map<string, RecoveryDay>();
  /** The day row of a date. 'raw' is the date field of the answer: its type goes into the reason when there is no date. */
  const dayOf = (value: unknown, drops: Drops, raw: unknown): RecoveryDay | null => {
    const date = ymdOf(value);
    if (!date) {
      noteDrop(drops, `no date (calendarDate: ${kindOf(raw)})`);
      return null;
    }
    if (date < from || date > to) {
      noteDrop(drops, 'date not in the range');
      return null;
    }
    let day = days.get(date);
    if (!day) days.set(date, (day = { date }));
    return day;
  };
  const dropsOf = new Map<RecoveryAnswerInfo, Drops>();
  const source = (key: RecoverySourceKey): RecoverySourceInfo => (report[key] ??= { status: 0, rows: 0 });

  /**
   * One request. 'parse' reads the body into 'days' and returns the number of rows that gave a value.
   * It notes in 'drops' why each other row gave none.
   */
  const ask = async (info: RecoveryAnswerInfo, path: string, parse: (body: unknown, drops: Drops) => number): Promise<void> => {
    // 0 stays when the request gets no answer.
    info.status = 0;
    const answer = await recoveryGet(path);
    info.status = answer.status;
    const stop = stopError(answer.status);
    if (stop) throw stop;
    if (!answer.hasBody) return;
    let drops = dropsOf.get(info);
    if (!drops) dropsOf.set(info, (drops = new Map()));
    info.rows += parse(answer.body, drops);
    const dropped = droppedText(drops);
    if (dropped) info.dropped = dropped;
    // The key names are for an answer with no rows only.
    delete info.keys;
    delete info.rowKeys;
    if (info.rows === 0) Object.assign(info, keyNames(answer.body));
  };

  /** HRV rows are flat, or have the values under hrvSummary (the one-day path). */
  const readHrv = (body: unknown, drops: Drops, requested?: string): number => {
    let count = 0;
    for (const row of rowsOf(body, HRV_LIST_KEYS)) {
      const flat = isRow(row.hrvSummary) ? row.hrvSummary : row;
      const hrv = hrvOf(flat);
      if (!hrv) {
        noteDrop(drops, `no HRV value (lastNightAvg: ${noReadingKind(flat.lastNightAvg)}, status: ${kindOf(flat.status)})`);
        continue;
      }
      const day = dayOf(ymdOf(flat.calendarDate) ?? ymdOf(row.calendarDate) ?? requested, drops, flat.calendarDate ?? row.calendarDate);
      if (!day) continue;
      day.hrv = hrv;
      count += 1;
    }
    return count;
  };

  /** Sleep rows are flat, or have the values under dailySleepDTO. */
  const readSleep = (body: unknown, drops: Drops, requested?: string): number => {
    let count = 0;
    for (const row of rowsOf(body, SLEEP_LIST_KEYS)) {
      const flat = isRow(row.dailySleepDTO) ? row.dailySleepDTO : row;
      const sleep = sleepOf(flat);
      if (!sleep) {
        noteDrop(drops, `no sleep time (sleepTimeSeconds: ${noReadingKind(flat.sleepTimeSeconds)})`);
        continue;
      }
      const day = dayOf(sleepDayOf(flat) ?? sleepDayOf(row) ?? requested, drops, flat.calendarDate ?? row.calendarDate);
      if (!day) continue;
      day.sleep = sleep;
      count += 1;
    }
    return count;
  };

  for (const [start, end] of dateBlocks(from, to, RECOVERY_BLOCK_DAYS)) {
    await ask(source('hrv'), `/hrv-service/hrv/daily/${start}/${end}`, (body, drops) => readHrv(body, drops));
  }

  for (const [start, end] of dateBlocks(from, to, RECOVERY_BLOCK_DAYS)) {
    const params = new URLSearchParams({ startDate: start, endDate: end });
    await ask(source('sleep'), `/sleep-service/sleep/dailySleepSummariesByDate?${params}`, (body, drops) => readSleep(body, drops));
  }

  for (const [start, end] of dateBlocks(from, to, SUMMARY_BLOCK_DAYS)) {
    const params = new URLSearchParams({ startDate: start, endDate: end });
    await ask(source('summaryRange'), `/usersummary-service/v2/dailysummaries?${params}`, (body, drops) => {
      let count = 0;
      // The spec gives { data: [...] }. A plain list is read too.
      for (const row of rowsOf(body, SUMMARY_LIST_KEYS)) {
        const battery = obj(row.bodyBattery);
        const bodyBattery = compact({
          high: reading(battery.maxValue, 1, 100),
          low: reading(battery.minValue, 1, 100),
          charged: reading(battery.chargedValue, 0, 100),
          drained: reading(battery.drainedValue, 0, 100),
        });
        const restingHr = reading(obj(row.heartRate).restingValue, 20, 150);
        const stressAvg = reading(obj(row.stress).avgLevel, 1, 100);
        if (!bodyBattery && restingHr === undefined && stressAvg === undefined) {
          const kinds = [
            `bodyBattery.maxValue: ${noReadingKind(battery.maxValue)}`,
            `heartRate.restingValue: ${noReadingKind(obj(row.heartRate).restingValue)}`,
            `stress.avgLevel: ${noReadingKind(obj(row.stress).avgLevel)}`,
          ];
          noteDrop(drops, `no values (${kinds.join(', ')})`);
          continue;
        }
        const day = dayOf(row.calendarDate, drops, row.calendarDate);
        if (!day) continue;
        if (bodyBattery) day.bodyBattery = bodyBattery;
        if (restingHr !== undefined) day.restingHr = restingHr;
        if (stressAvg !== undefined) day.stressAvg = stressAvg;
        count += 1;
      }
      return count;
    });
  }

  // Only the one-day summary has the Body Battery at wake time and the 7-day resting heart rate.
  const yesterday = ymdShift(to, -1);
  for (const date of [to, yesterday]) {
    if (date < from) continue;
    const params = new URLSearchParams({ calendarDate: date });
    await ask(source('summaryDay'), `/usersummary-service/usersummary/daily?${params}`, (body, drops) => {
      const row = obj(body);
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
      if (!one && restingHr === undefined && restingHr7d === undefined && stressAvg === undefined) {
        const kinds = [
          `restingHeartRate: ${noReadingKind(row.restingHeartRate)}`,
          `averageStressLevel: ${noReadingKind(row.averageStressLevel)}`,
          `bodyBatteryHighestValue: ${noReadingKind(row.bodyBatteryHighestValue)}`,
        ];
        noteDrop(drops, `no values (${kinds.join(', ')})`);
        return 0;
      }
      // The request names the day, so a missing calendarDate in the answer is not a reason to drop it.
      const day = dayOf(ymdOf(row.calendarDate) ?? date, drops, row.calendarDate);
      if (!day) return 0;
      if (one) day.bodyBattery = { ...day.bodyBattery, ...one };
      if (restingHr !== undefined) day.restingHr = restingHr;
      if (restingHr7d !== undefined) day.restingHr7d = restingHr7d;
      if (stressAvg !== undefined) day.stressAvg = stressAvg;
      return 1;
    });
  }

  // The one-day paths of HRV and sleep, so the newest night still arrives when the range path gives nothing.
  // Today and yesterday when the range gave no rows; today alone when only its row is missing. 4 requests at most.
  const fallback = async (
    key: 'hrv' | 'sleep',
    has: (day: RecoveryDay) => boolean,
    path: (date: string) => string,
    read: (body: unknown, drops: Drops, requested: string) => number
  ) => {
    const info = source(key);
    const dates = (info.rows === 0 ? [to, yesterday] : [to]).filter((date) => {
      const day = days.get(date);
      return date >= from && !(day && has(day));
    });
    for (const date of dates) {
      const one = (info.oneDay ??= { status: 0, rows: 0 });
      try {
        await ask(one, path(date), (body, drops) => read(body, drops, date));
      } catch {
        // The fallback is extra. Its error is in 'report' and does not fail the sync. No more fallback requests go out.
        return false;
      }
    }
    return true;
  };
  const more = await fallback('hrv', (day) => !!day.hrv, (date) => `/hrv-service/hrv/${date}`, readHrv);
  if (more) {
    await fallback(
      'sleep',
      (day) => !!day.sleep,
      (date) => `/sleep-service/sleep/dailySleep?${new URLSearchParams({ date })}`,
      readSleep
    );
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
