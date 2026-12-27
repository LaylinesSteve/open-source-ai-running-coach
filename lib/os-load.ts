/**
 * Training load of the owner: the threshold heart rate and the model snapshot for the OS page and the coach.
 * Server-only (reads env, the store and Garmin).
 */
import 'server-only';

import { fetchHeartRateZones } from '@/lib/garmin';
import { buildLoadSnapshot } from '@/lib/load-model';
import { LOAD, LOAD_KEYS, type LoadSnapshot, type StoredThreshold, type ThresholdSource } from '@/lib/load-types';
import type { GymLevel, TrainingEntry } from '@/lib/os-types';
import { osKey, ownerEnv } from '@/lib/os-actor';
import { dropIfDisconnected, recoveryConfigured } from '@/lib/os-recovery';
import { getJson, setJson } from '@/lib/store';
import { addDaysYmd } from '@/lib/training-log';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The Garmin zones are read again when the stored value is older than this. */
const REFRESH_MS = 7 * DAY_MS;
const STORE_TTL_SEC = 365 * 24 * 60 * 60;
/** A page read does not wait longer than this for Garmin. */
const GARMIN_WAIT_MS = 5000;
/** After a failed Garmin read, this instance does not try again inside this time. */
const RETRY_MS = 10 * 60 * 1000;
/** Limits of the env values. */
const ENV_THRESHOLD = { min: 100, max: 210 } as const;
/** Limits of a stored or computed heart rate. */
const HR = { min: 100, max: 220 } as const;

/** The time of the last failed read of the zones, for each actor: one athlete's failure does not delay another's read. */
const lastFailAt = new Map<string, number>();

function wholeEnv(name: string, min: number, max: number): number | undefined {
  // OS_THRESHOLD_HR and OS_MAX_HR are the owner's heart rates.
  const raw = ownerEnv(name);
  if (!/^\d{2,3}$/.test(raw)) return undefined;
  const value = Number(raw);
  return value >= min && value <= max ? value : undefined;
}

function hrValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= HR.min && value <= HR.max ? value : undefined;
}

function cleanStored(value: unknown): StoredThreshold | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<StoredThreshold>;
  if (typeof v.fetchedAt !== 'string') return null;
  const out: StoredThreshold = { fetchedAt: v.fetchedAt };
  const thresholdHr = hrValue(v.thresholdHr);
  const maxHr = hrValue(v.maxHr);
  if (thresholdHr !== undefined) out.thresholdHr = thresholdHr;
  if (maxHr !== undefined) out.maxHr = maxHr;
  return out;
}

/** The stored Garmin zones, read again from Garmin when they are old. A failure keeps the old value. */
async function garminZones(): Promise<StoredThreshold | null> {
  let stored: StoredThreshold | null = null;
  try {
    stored = cleanStored(await getJson<StoredThreshold>(osKey(LOAD_KEYS.threshold)));
  } catch {
    stored = null;
  }
  const age = stored ? Date.now() - Date.parse(stored.fetchedAt) : Infinity;
  const fresh = Number.isFinite(age) && age >= 0 && age < REFRESH_MS;
  if (fresh || !recoveryConfigured() || Date.now() - (lastFailAt.get(osKey('zones')) ?? 0) < RETRY_MS) return stored;

  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Garmin zones timeout')), GARMIN_WAIT_MS);
    });
    const read = fetchHeartRateZones();
    // The read can end after the timeout: its error must not be an unhandled rejection.
    read.catch(() => undefined);
    const zones = await Promise.race([read, late]).finally(() => clearTimeout(timer));
    // No zones at Garmin (null): the old values stay, and fetchedAt is the time of this check.
    const next: StoredThreshold = { ...(stored ?? {}), fetchedAt: new Date().toISOString() };
    const thresholdHr = hrValue(zones?.thresholdHr);
    const maxHr = hrValue(zones?.maxHr);
    if (zones && (thresholdHr !== undefined || maxHr !== undefined)) {
      delete next.thresholdHr;
      delete next.maxHr;
      if (thresholdHr !== undefined) next.thresholdHr = thresholdHr;
      if (maxHr !== undefined) next.maxHr = maxHr;
    }
    await setJson(osKey(LOAD_KEYS.threshold), next, STORE_TTL_SEC);
    await dropIfDisconnected(osKey(LOAD_KEYS.threshold));
    return next;
  } catch {
    if (lastFailAt.size > 500) lastFailAt.clear();
    lastFailAt.set(osKey('zones'), Date.now());
    return stored;
  }
}

/**
 * The owner's threshold heart rate. Order: OS_THRESHOLD_HR, OS_MAX_HR x the threshold share, the Garmin zones.
 * It is never estimated from activity data. Never throws.
 */
export async function ownerThreshold(): Promise<{ thresholdHr?: number; source: ThresholdSource }> {
  try {
    const direct = wholeEnv('OS_THRESHOLD_HR', ENV_THRESHOLD.min, ENV_THRESHOLD.max);
    if (direct !== undefined) return { thresholdHr: direct, source: 'env' };
    const envMax = wholeEnv('OS_MAX_HR', HR.min, HR.max);
    if (envMax !== undefined) return { thresholdHr: Math.round(envMax * LOAD.thresholdShareOfMax), source: 'env' };

    const zones = await garminZones();
    if (zones?.thresholdHr !== undefined) return { thresholdHr: zones.thresholdHr, source: 'garmin' };
    if (zones?.maxHr !== undefined) return { thresholdHr: Math.round(zones.maxHr * LOAD.thresholdShareOfMax), source: 'garmin' };
  } catch {
    // No threshold: the model uses relative effort and the fixed rates.
  }
  return { source: 'none' };
}

type LogReader = (fromYmd: string, toYmd: string) => Promise<TrainingEntry[]>;

/**
 * The load snapshot from the merged log of the last LOAD.historyDays days. null when the log is empty
 * or a read failed. Never throws.
 *
 * lib/os-data.ts imports this module, so this module has no static import of lib/os-data.ts.
 * os-data passes its own loadLogEntries as readLog. Other callers leave it out and get a lazy import.
 */
export async function loadTrainingSnapshot(
  today: string,
  gymLevel: GymLevel,
  readLog?: LogReader
): Promise<LoadSnapshot | null> {
  try {
    const read: LogReader = readLog ?? (await import('@/lib/os-data')).loadLogEntries;
    const from = addDaysYmd(today, -(LOAD.historyDays - 1));
    const [entries, threshold] = await Promise.all([read(from, today), ownerThreshold()]);
    if (!Array.isArray(entries) || entries.length === 0) return null;
    return buildLoadSnapshot(entries, today, {
      thresholdHr: threshold.thresholdHr,
      thresholdSource: threshold.source,
      gymLevel,
    });
  } catch {
    return null;
  }
}
