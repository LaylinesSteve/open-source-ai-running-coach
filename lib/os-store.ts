import 'server-only';
import { cleanGymIntents, intentDateOk } from '@/lib/gym';
import { osKey } from '@/lib/os-actor';
import { countAttempt, deleteKeys, getJson, setJson } from '@/lib/store';
import {
  EMPTY_GYM_STATE,
  OS_COUNTERS,
  OS_DATE_RE,
  OS_KEYS,
  OS_LIMITS,
  OS_MONTH_RE,
  OS_TTL_SEC,
  type GymAuthCache,
  type GymClass,
  type GymIntent,
  type GymIntents,
  type GymSyncState,
  type GymUpcoming,
  type OsBrief,
  type OsChatMessage,
  type OsLinks,
  type OsStravaAuth,
  type OsStravaState,
  type StravaEntry,
} from '@/lib/os-types';

/** Redis accessors of the Fitness OS. Each key is the key of the current actor (osKey): the owner keeps the fixed names, a user gets a prefix. */

/** Months 'YYYY-MM' from the month of fromYmd to the month of toYmd, ascending. */
export function monthsBetween(fromYmd: string, toYmd: string): string[] {
  if (!OS_DATE_RE.test(fromYmd) || !OS_DATE_RE.test(toYmd) || fromYmd > toYmd) return [];
  let year = Number(fromYmd.slice(0, 4));
  let month = Number(fromYmd.slice(5, 7));
  const last = toYmd.slice(0, 7);
  const months: string[] = [];
  // The limit stops a loop on a date with a month that is not 01 to 12.
  for (let i = 0; i < 1200; i++) {
    const ym = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
    if (ym > last) break;
    months.push(ym);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

async function getList<T>(key: string): Promise<T[]> {
  const value = await getJson<T[]>(key);
  return Array.isArray(value) ? value : [];
}

// ---- Gym ----

export function getGymAuth(): Promise<GymAuthCache | null> {
  return getJson<GymAuthCache>(osKey(OS_KEYS.gymAuth));
}

export function setGymAuth(auth: GymAuthCache | null): Promise<void> {
  return auth ? setJson(osKey(OS_KEYS.gymAuth), auth, OS_TTL_SEC.gymAuth) : deleteKeys(osKey(OS_KEYS.gymAuth));
}

export async function getGymState(): Promise<GymSyncState> {
  const stored = await getJson<GymSyncState>(osKey(OS_KEYS.gymState));
  // The nested objects are copied, so a caller cannot change EMPTY_GYM_STATE.
  return {
    ...EMPTY_GYM_STATE,
    ...stored,
    pending: { ...(stored?.pending ?? {}) },
    backfill: { ...EMPTY_GYM_STATE.backfill, ...(stored?.backfill ?? {}) },
  };
}

export function setGymState(state: GymSyncState): Promise<void> {
  return setJson(osKey(OS_KEYS.gymState), state, OS_TTL_SEC.log);
}

export async function getGymMonth(ym: string): Promise<GymClass[]> {
  if (!OS_MONTH_RE.test(ym)) return [];
  return getList<GymClass>(osKey(OS_KEYS.gymMonth + ym));
}

export async function setGymMonth(ym: string, classes: GymClass[]): Promise<void> {
  if (!OS_MONTH_RE.test(ym)) return;
  await setJson(osKey(OS_KEYS.gymMonth + ym), classes, OS_TTL_SEC.log);
}

export async function getGymClassesBetween(fromYmd: string, toYmd: string): Promise<GymClass[]> {
  const months = await Promise.all(monthsBetween(fromYmd, toYmd).map(getGymMonth));
  return months
    .flat()
    .filter((c) => c.date >= fromYmd && c.date <= toYmd)
    .sort((a, b) => b.startAt.localeCompare(a.startAt));
}

export function getGymUpcoming(): Promise<GymUpcoming | null> {
  return getJson<GymUpcoming>(osKey(OS_KEYS.gymUpcoming));
}

export function setGymUpcoming(value: GymUpcoming): Promise<void> {
  return setJson(osKey(OS_KEYS.gymUpcoming), value, OS_TTL_SEC.gymUpcoming);
}

/** The owner's choices for the class days. {} when there are none. */
export async function getGymIntents(): Promise<GymIntents> {
  return cleanGymIntents(await getJson<unknown>(osKey(OS_KEYS.gymIntent)));
}

/**
 * Set the choice of one date, or remove it with null. Dates far from `today` do not stay in the map.
 * Returns the new map. A date outside the window makes no change.
 */
export async function setGymIntent(date: string, intent: GymIntent | null, today: string): Promise<GymIntents> {
  const next = cleanGymIntents(await getJson<unknown>(osKey(OS_KEYS.gymIntent)), today);
  if (intentDateOk(date, today)) {
    if (intent === 'yes' || intent === 'no') next[date] = intent;
    else delete next[date];
  }
  if (Object.keys(next).length) await setJson(osKey(OS_KEYS.gymIntent), next, OS_TTL_SEC.gymIntent);
  else await deleteKeys(osKey(OS_KEYS.gymIntent));
  return next;
}

// ---- Strava copy ----

export function getOsStravaAuth(): Promise<OsStravaAuth | null> {
  return getJson<OsStravaAuth>(osKey(OS_KEYS.stravaAuth));
}

export function setOsStravaAuth(auth: OsStravaAuth | null): Promise<void> {
  return auth ? setJson(osKey(OS_KEYS.stravaAuth), auth, OS_TTL_SEC.stravaAuth) : deleteKeys(osKey(OS_KEYS.stravaAuth));
}

export async function getOsStravaState(): Promise<OsStravaState> {
  return (await getJson<OsStravaState>(osKey(OS_KEYS.stravaState))) ?? {};
}

export function setOsStravaState(state: OsStravaState): Promise<void> {
  return setJson(osKey(OS_KEYS.stravaState), state, OS_TTL_SEC.log);
}

export async function getStravaMonth(ym: string): Promise<StravaEntry[]> {
  if (!OS_MONTH_RE.test(ym)) return [];
  return getList<StravaEntry>(osKey(OS_KEYS.stravaMonth + ym));
}

export async function setStravaMonth(ym: string, rows: StravaEntry[]): Promise<void> {
  if (!OS_MONTH_RE.test(ym)) return;
  await setJson(osKey(OS_KEYS.stravaMonth + ym), rows, OS_TTL_SEC.log);
}

export async function getStravaEntriesBetween(fromYmd: string, toYmd: string): Promise<StravaEntry[]> {
  const months = await Promise.all(monthsBetween(fromYmd, toYmd).map(getStravaMonth));
  return months
    .flat()
    .filter((row) => row.date >= fromYmd && row.date <= toYmd)
    .sort((a, b) => b.startAt.localeCompare(a.startAt));
}

// ---- Links, brief, chat ----

export async function getOsLinks(): Promise<OsLinks> {
  const links = await getJson<OsLinks>(osKey(OS_KEYS.links));
  return { splits: Array.isArray(links?.splits) ? links.splits : [] };
}

export function setOsLinks(links: OsLinks): Promise<void> {
  return setJson(osKey(OS_KEYS.links), links, OS_TTL_SEC.log);
}

export function getOsBrief(): Promise<OsBrief | null> {
  return getJson<OsBrief>(osKey(OS_KEYS.brief));
}

export function setOsBrief(brief: OsBrief): Promise<void> {
  return setJson(osKey(OS_KEYS.brief), brief, OS_TTL_SEC.brief);
}

export function getOsChat(): Promise<OsChatMessage[]> {
  return getList<OsChatMessage>(osKey(OS_KEYS.chat));
}

export function setOsChat(messages: OsChatMessage[]): Promise<void> {
  return messages.length ? setJson(osKey(OS_KEYS.chat), messages, OS_TTL_SEC.chat) : deleteKeys(osKey(OS_KEYS.chat));
}

/**
 * Run fn while no other sync of the same source runs. The lock is a counter with a TTL,
 * so it frees itself when the holder stops before the delete.
 */
export async function withOsLock<T>(name: 'gym' | 'strava', fn: () => Promise<T>): Promise<T | 'locked'> {
  const key = osKey(name === 'gym' ? OS_COUNTERS.gymLock : OS_COUNTERS.stravaLock);
  const n = await countAttempt(key, OS_LIMITS.lockSec);
  // The key belongs to the other caller here, so it stays.
  if (n > 1) return 'locked';
  try {
    return await fn();
  } finally {
    await deleteKeys(key).catch(() => {});
  }
}
