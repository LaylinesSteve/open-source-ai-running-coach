import 'server-only';
import { currentActor, ownerEnv } from '@/lib/os-actor';
import { endUserStravaAccess, userStravaToken } from '@/lib/users';
import type { StravaSource } from '@/lib/os-types';
import { createHash } from 'node:crypto';

import { getAccessTokenForPlan } from '@/lib/ai-plan';
import { openToken, sealToken } from '@/lib/garmin-oauth';
import {
  getOsStravaAuth,
  getOsStravaState,
  getStravaMonth,
  monthsBetween,
  setOsStravaAuth,
  setOsStravaState,
  setStravaMonth,
  withOsLock,
} from '@/lib/os-store';
import { STRAVA_DENIED_TEXT, STRAVA_SYNC, type StravaEntry, type StravaSyncResult } from '@/lib/os-types';
import { getPlan } from '@/lib/store';
import { fetchStravaActivities, fetchStravaActivity, refreshStravaToken } from '@/lib/strava';
import { isGymLikeSport, toStravaEntry } from '@/lib/training-log';

const DAY_SEC = 24 * 60 * 60;

/** Thrown by syncOwnerStrava when no plan token and no env token exist. The sync route maps it to 'no_strava'. */
export class NoStravaError extends Error {
  constructor() {
    super('No Strava connection found. Connect Strava on your plan.');
    this.name = 'NoStravaError';
  }
}

/**
 * Strava refused the activities list (401 or 403) for a token that the refresh accepted.
 * The message tells the owner what to do; 'source' tells which token it was.
 */
export class StravaDeniedError extends Error {
  source: StravaSource;

  constructor(source: StravaSource) {
    super(STRAVA_DENIED_TEXT[source]);
    this.name = 'StravaDeniedError';
    this.source = source;
  }
}

/** The plan of the current actor: the owner's plan from env, or the plan of the user. No I/O. */
export function ownerPlanId(): string | null {
  const actor = currentActor();
  return actor.kind === 'owner' ? envOwnerPlanId() : (actor.planId ?? null);
}

/** The owner's plan, from env alone. It needs no actor: use it only to test whether a plan IS the owner's plan. */
export function envOwnerPlanId(): string | null {
  const direct = process.env.OS_PLAN_ID?.trim();
  if (direct) return direct;
  const first = (process.env.GARMIN_PLAN_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .find(Boolean);
  return first ?? null;
}

function readSealed(sealed: string): { accessToken?: string; refreshToken?: string } {
  try {
    const value = JSON.parse(openToken(sealed)) as Record<string, unknown>;
    return {
      accessToken: typeof value.accessToken === 'string' ? value.accessToken : undefined,
      refreshToken: typeof value.refreshToken === 'string' ? value.refreshToken : undefined,
    };
  } catch {
    // A changed seal key makes the cache unreadable. The env token then starts a new one.
    return {};
  }
}

/** Names the env value that a cache belongs to. A short hash: the token itself is not stored in clear text. */
function envMark(envRefresh: string): string {
  return createHash('sha256').update(`os-strava-env:${envRefresh}`).digest('hex').slice(0, 16);
}

async function envStravaToken(envRefresh: string): Promise<string> {
  const cached = await getOsStravaAuth();
  const mark = envMark(envRefresh);
  // The cache belongs to one env value. After a change of STRAVA_REFRESH_TOKEN (for example to a token with a wider
  // scope) the cached tokens are the old ones, so they are not used.
  const sameEnv = cached?.envMark === mark;
  const legacy = !!cached && cached.envMark === undefined;
  const held = cached && (sameEnv || legacy) ? readSealed(cached.sealed) : {};
  const now = Math.floor(Date.now() / 1000);
  if (cached && sameEnv && held.accessToken && cached.expiresAt - now > 300) return held.accessToken;

  // Strava can rotate the refresh token, so the cached one is newer than the same env value.
  // A cache with no mark can be from another env value: there the env value goes first.
  const first = sameEnv ? held.refreshToken ?? envRefresh : envRefresh;
  const second = sameEnv ? envRefresh : held.refreshToken;
  let tokens;
  try {
    tokens = await refreshStravaToken(first);
  } catch (e) {
    if (!second || second === first) throw e;
    tokens = await refreshStravaToken(second);
  }
  await setOsStravaAuth({
    sealed: sealToken(JSON.stringify({ accessToken: tokens.access_token, refreshToken: tokens.refresh_token })),
    expiresAt: tokens.expires_at,
    envMark: mark,
  });
  return tokens.access_token;
}

/**
 * Ends the cached access token and keeps the refresh token. After a refused activities request the next sync
 * gets a new access token, so a wider scope on the same refresh token is not hidden for hours.
 */
async function endEnvAccessToken(): Promise<void> {
  try {
    const cached = await getOsStravaAuth();
    if (cached && cached.expiresAt > 0) await setOsStravaAuth({ ...cached, expiresAt: 0 });
  } catch {
    // The refusal is the error the caller needs.
  }
}

export async function ownerStravaToken(): Promise<{ token: string; source: StravaSource } | null> {
  const actor = currentActor();
  // A user has one Strava connection: their own. The owner's plan token and env token are never used for a user.
  if (actor.kind === 'user') {
    const token = await userStravaToken(actor.userId);
    return token ? { token, source: 'user' } : null;
  }
  const envRefresh = ownerEnv('STRAVA_REFRESH_TOKEN');
  const planId = ownerPlanId();
  if (planId) {
    try {
      const plan = await getPlan(planId);
      if (plan?.stravaRefreshToken) {
        const token = await getAccessTokenForPlan(plan);
        if (token) return { token, source: 'plan' };
      }
    } catch (e) {
      // A dead plan connection must not block the env token.
      if (!envRefresh) throw e;
    }
  }
  if (envRefresh) return { token: await envStravaToken(envRefresh), source: 'env' };
  return null;
}

function newestFirst(a: StravaEntry, b: StravaEntry): number {
  return (Date.parse(b.startAt) || 0) - (Date.parse(a.startAt) || 0) || b.id - a.id;
}

/** The athlete's description as one short line. '' when there is none. */
function cleanNote(value: unknown): string {
  if (typeof value !== 'string') return '';
  // Control characters go out, and all white space becomes one space.
  const text = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  // A cut in the middle of an emoji leaves half of it: that half goes out.
  return text.slice(0, STRAVA_SYNC.noteMax).replace(/[\uD800-\uDBFF]$/, '').trim();
}

function ymdOf(epochSec: number): string {
  return new Date(epochSec * 1000).toISOString().slice(0, 10);
}

/** Short and free of tokens: Strava's error body can be long. */
function errorText(e: unknown): string {
  return (e instanceof Error ? e.message : 'Strava sync failed.').slice(0, 300);
}

async function runSync(): Promise<StravaSyncResult> {
  const actor = currentActor();
  const auth = await ownerStravaToken();
  if (!auth) throw new NoStravaError();

  const state = await getOsStravaState();
  const now = Math.floor(Date.now() / 1000);
  // One time each week the full first window is read again. This repairs late uploads and edited start dates.
  const full =
    state.newestStartEpoch === undefined ||
    !state.lastFullAt ||
    Date.now() - Date.parse(state.lastFullAt) > 7 * DAY_SEC * 1000;
  const afterSec =
    (full ? now - STRAVA_SYNC.firstWindowDays * DAY_SEC : state.newestStartEpoch!) - STRAVA_SYNC.overlapDays * DAY_SEC;
  const afterMs = afterSec * 1000;

  // Strict: a failed page throws here, before any shard write.
  let activities: Awaited<ReturnType<typeof fetchStravaActivities>>;
  try {
    activities = await fetchStravaActivities(auth.token, STRAVA_SYNC.perPage, { after: afterSec, strict: true });
  } catch (e) {
    // The raw "request failed (401)" does not tell the owner what to do. The fix depends on the source of the token.
    const status = (e as { status?: unknown } | null)?.status;
    if (status === 401 || status === 403) {
      if (auth.source === 'env') await endEnvAccessToken();
      if (auth.source === 'user' && actor.kind === 'user') await endUserStravaAccess(actor.userId).catch(() => {});
      throw new StravaDeniedError(auth.source);
    }
    throw e;
  }
  const fetched = new Map<number, StravaEntry>();
  for (const a of activities) {
    if (!a || typeof a.id !== 'number' || typeof a.start_date !== 'string') continue;
    const entry = toStravaEntry(a);
    if (/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) fetched.set(entry.id, entry);
  }

  // One day of margin on each side: the local date of a row can differ from its UTC date.
  const months = new Set(monthsBetween(ymdOf(afterSec - DAY_SEC), ymdOf(now + DAY_SEC)));
  for (const entry of fetched.values()) months.add(entry.date.slice(0, 7));

  const stored = new Map<string, StravaEntry[]>();
  await Promise.all([...months].map(async (ym) => stored.set(ym, await getStravaMonth(ym))));

  // Rows in the window, by id, from all months: an edited start time can move a row to another month.
  const inWindow = new Map<number, StravaEntry>();
  for (const rows of stored.values()) {
    for (const row of rows) if (!(Date.parse(row.startAt) <= afterMs)) inWindow.set(row.id, row);
  }

  let added = 0;
  let updated = 0;
  for (const entry of fetched.values()) {
    const old = inWindow.get(entry.id);
    if (!old) {
      added++;
      continue;
    }
    updated++;
    // The list endpoint has no calories, so the detail values stay with the row.
    if (entry.calories === undefined && old.calories !== undefined) entry.calories = old.calories;
    if (old.detailAt) entry.detailAt = old.detailAt;
    // The description comes from the detail endpoint too.
    if (old.note !== undefined) entry.note = old.note;
    if (old.detailV) entry.detailV = old.detailV;
  }
  let removed = 0;
  for (const id of inWindow.keys()) if (!fetched.has(id)) removed++;

  const next = new Map<string, StravaEntry[]>();
  for (const ym of months) {
    const kept = (stored.get(ym) ?? []).filter((row) => Date.parse(row.startAt) <= afterMs && !fetched.has(row.id));
    const fresh = [...fetched.values()].filter((entry) => entry.date.slice(0, 7) === ym);
    const rows = [...kept, ...fresh].sort(newestFirst);
    next.set(ym, rows);
    if (JSON.stringify(rows) !== JSON.stringify(stored.get(ym) ?? [])) await setStravaMonth(ym, rows);
  }

  // Calories and the athlete's description come from the detail endpoint. Only gym-like rows need them, and only a few per sync.
  const cutoff = ymdOf(now - STRAVA_SYNC.detailWindowDays * DAY_SEC);
  const noteCutoff = ymdOf(now - STRAVA_SYNC.noteBackfillDays * DAY_SEC);
  const freshCutoff = ymdOf(now - STRAVA_SYNC.noteFreshDays * DAY_SEC);
  const needsDetail = (row: StravaEntry) => {
    if (row.date < cutoff || !isGymLikeSport(row.sportType)) return false;
    if (!row.detailAt) return true;
    // A row from before the description field.
    if (row.detailV !== 2 && row.date >= noteCutoff) return true;
    // The athlete often writes the description some time after the upload.
    return row.date >= freshCutoff && !(now * 1000 - Date.parse(row.detailAt) < STRAVA_SYNC.noteFreshMs);
  };
  const need = [...next.values()]
    .flat()
    .filter(needsDetail)
    .sort(newestFirst)
    .slice(0, STRAVA_SYNC.detailPerSync);
  let detailed = 0;
  const touched = new Set<string>();
  for (const row of need) {
    let detail = null;
    try {
      detail = await fetchStravaActivity(auth.token, row.id);
    } catch {
      detail = null;
    }
    // Null is a rate limit or an error. The next sync continues from here.
    if (!detail) break;
    if (typeof detail.calories === 'number' && Number.isFinite(detail.calories)) row.calories = detail.calories;
    const note = cleanNote(detail.description);
    if (note) row.note = note;
    else delete row.note;
    row.detailV = 2;
    row.detailAt = new Date().toISOString();
    touched.add(row.date.slice(0, 7));
    detailed++;
  }
  for (const ym of touched) await setStravaMonth(ym, next.get(ym) ?? []);

  // A manual entry with a future date must not move the window past real activities.
  let newest = state.newestStartEpoch;
  for (const entry of fetched.values()) {
    const start = Math.floor(Date.parse(entry.startAt) / 1000);
    if (Number.isFinite(start) && start <= now && (newest === undefined || start > newest)) newest = start;
  }
  await setOsStravaState({
    lastSyncAt: new Date().toISOString(),
    lastFullAt: full ? new Date().toISOString() : state.lastFullAt,
    newestStartEpoch: newest,
    source: auth.source,
  });

  return { source: auth.source, fetched: fetched.size, added, updated, removed, detailed };
}

/** Copies the owner's Strava activities (all sport types) to the month shards. */
export function syncOwnerStrava(): Promise<StravaSyncResult | 'locked'> {
  return withOsLock('strava', async () => {
    try {
      return await runSync();
    } catch (e) {
      try {
        const state = await getOsStravaState();
        // The source of a refused token is stored, so the page names the right connection.
        const source = e instanceof StravaDeniedError ? { source: e.source } : {};
        await setOsStravaState({ ...state, ...source, lastError: errorText(e) });
      } catch {
        // The first error is the one the caller needs.
      }
      throw e;
    }
  });
}
