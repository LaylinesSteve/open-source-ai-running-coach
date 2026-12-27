/**
 * Garmin recovery data of the owner: sync into the store and read for the OS page and the coach.
 * Server-only (reads GARMIN_PERSONAL_API_KEY and the store).
 */
import { fetchRecoveryDays } from '@/lib/garmin';
import { assessRecovery, daytimeView } from '@/lib/recovery';
import {
  RECOVERY_KEYS,
  RECOVERY_LIMITS,
  type RecoveryDay,
  type RecoverySnapshot,
  type RecoverySources,
  type RecoveryStore,
} from '@/lib/recovery-types';
import { currentActor, osKey } from '@/lib/os-actor';
import { deleteKeys, getJson, setJson } from '@/lib/store';

const STORE_TTL_SEC = 365 * 24 * 60 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Days in the 'recent' trend of the snapshot. */
const TREND_DAYS = 7;

export function recoveryConfigured(): boolean {
  // The Garmin key in env is the owner's watch. A user has recovery data only from a key of their own.
  const actor = currentActor();
  return actor.kind === 'owner' ? Boolean(process.env.GARMIN_PERSONAL_API_KEY?.trim()) : Boolean(actor.garminKey);
}

function shift(ymd: string, days: number): string {
  return new Date(Date.parse(ymd + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);
}

function cleanDays(value: unknown): RecoveryDay[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (day): day is RecoveryDay => Boolean(day) && typeof day === 'object' && YMD_RE.test(String((day as RecoveryDay).date))
  );
}

export async function getRecoveryStore(): Promise<RecoveryStore> {
  const stored = await getJson<RecoveryStore>(osKey(RECOVERY_KEYS.days));
  if (!stored || typeof stored !== 'object') return { days: [] };
  return { ...stored, days: cleanDays(stored.days) };
}

/** Fresh rows replace the stored rows of the same date. Newest first, max keepDays. */
function mergeDays(stored: RecoveryDay[], fresh: RecoveryDay[], today: string): RecoveryDay[] {
  const oldest = shift(today, -(RECOVERY_LIMITS.keepDays - 1));
  const byDate = new Map<string, RecoveryDay>();
  for (const day of stored) byDate.set(day.date, day);
  for (const day of fresh) {
    const before = byDate.get(day.date);
    if (!before) {
      byDate.set(day.date, day);
      continue;
    }
    // A source that failed in this sync keeps the value of the last sync. The groups merge key by key:
    // only the newest 2 days get the Body Battery at wake again, so an older day must keep its stored value.
    const merged: RecoveryDay = { ...before, ...day };
    if (before.hrv || day.hrv) merged.hrv = { ...before.hrv, ...day.hrv };
    if (before.sleep || day.sleep) merged.sleep = { ...before.sleep, ...day.sleep };
    if (before.bodyBattery || day.bodyBattery) merged.bodyBattery = { ...before.bodyBattery, ...day.bodyBattery };
    byDate.set(day.date, merged);
  }
  return [...byDate.values()]
    .filter((day) => day.date >= oldest)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, RECOVERY_LIMITS.keepDays);
}

/**
 * Days to read, today included. The first sync reads firstWindowDays. A later sync reads again from the newest
 * stored day, so the days since the last sync get a row too: refreshDays at least, firstWindowDays at most.
 */
function syncWindowDays(stored: RecoveryDay[], today: string): number {
  if (!stored.length) return RECOVERY_LIMITS.firstWindowDays;
  const newest = stored.reduce((max, day) => (day.date > max ? day.date : max), stored[0].date);
  const sinceNewest = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(newest + 'T00:00:00Z')) / DAY_MS) + 1;
  return Math.min(RECOVERY_LIMITS.firstWindowDays, Math.max(RECOVERY_LIMITS.refreshDays, sinceNewest));
}

/**
 * A sync can end after the user disconnected the watch or replaced the key: it started with the old key.
 * Its write is then removed, so health data does not come back after a disconnect.
 */
export async function dropIfDisconnected(key: string): Promise<void> {
  const actor = currentActor();
  if (actor.kind !== 'user') return;
  const { getUserGarminKey } = await import('@/lib/users');
  if ((await getUserGarminKey(actor.userId)) !== actor.garminKey) await deleteKeys(key);
}

/** Read Garmin and save the days. Never throws: an error is stored as lastError. */
export async function syncRecovery(today: string): Promise<{ ok: boolean; days: number; error?: string }> {
  if (!recoveryConfigured()) return { ok: false, days: 0, error: 'Garmin is not set up.' };
  if (!YMD_RE.test(today)) return { ok: false, days: 0, error: 'The date is not valid.' };

  let store: RecoveryStore;
  try {
    store = await getRecoveryStore();
  } catch {
    // No write here: an empty store with an error would replace the saved days.
    return { ok: false, days: 0, error: 'The recovery data is not available.' };
  }
  // What each Garmin source answered: status, rows and key names, never values. It is stored after an error too.
  const sources: RecoverySources = {};
  try {
    const fresh = await fetchRecoveryDays(shift(today, -(syncWindowDays(store.days, today) - 1)), today, sources);
    // The athlete's day of this fetch: it tells a row with final values from a row that was read during its own day.
    const days = mergeDays(store.days, fresh.map((day) => ({ ...day, fetchedOn: today })), today);
    await setJson(
      osKey(RECOVERY_KEYS.days),
      { days, lastSyncAt: new Date().toISOString(), sources } satisfies RecoveryStore,
      STORE_TTL_SEC
    );
    await dropIfDisconnected(osKey(RECOVERY_KEYS.days));
    return { ok: true, days: fresh.length };
  } catch (e) {
    // Garmin messages have a status code and a path, never the key or the token.
    const error = (e instanceof Error && e.message ? e.message : 'Garmin sync failed.').slice(0, 200);
    await setJson(osKey(RECOVERY_KEYS.days), { ...store, lastError: error, sources } satisfies RecoveryStore, STORE_TTL_SEC).catch(() => {});
    await dropIfDisconnected(osKey(RECOVERY_KEYS.days)).catch(() => {});
    return { ok: false, days: 0, error };
  }
}

/** What the OS page and the coach read. Never throws. */
export async function loadRecoverySnapshot(today: string): Promise<RecoverySnapshot> {
  if (!recoveryConfigured()) return { configured: false, recent: [] };
  try {
    const store = await getRecoveryStore();
    const trendFrom = shift(today, -(TREND_DAYS - 1));
    const recent = store.days.filter((day) => day.date >= trendFrom && day.date <= today).reverse();
    const snapshot: RecoverySnapshot = { configured: true, recent };
    const row = store.days.find((day) => day.date === today);
    if (row) snapshot.today = row;
    if (store.days.length) snapshot.assessment = assessRecovery(today, store.days);
    // Yesterday's daytime values, for the "daytime data only" state of the page and the notes.
    const daytime = daytimeView(today, store.days);
    if (daytime) snapshot.daytime = daytime;
    if (store.lastSyncAt) snapshot.lastSyncAt = store.lastSyncAt;
    if (store.lastError) snapshot.lastError = store.lastError;
    if (store.sources && typeof store.sources === 'object' && !Array.isArray(store.sources)) snapshot.sources = store.sources;
    return snapshot;
  } catch {
    return { configured: true, recent: [], lastError: 'The recovery data is not available.' };
  }
}
