import 'server-only';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { openToken, sealToken } from '@/lib/garmin-oauth';
import { USER_ID_RE, type OsActor } from '@/lib/os-actor';
import { countAttempt, deleteKeys, getJson, getPlan, setJson } from '@/lib/store';
import { refreshStravaToken, type StravaAthleteProfile } from '@/lib/strava';

/**
 * User accounts of the Athlete OS. A user is made by "Connect with Strava": the Strava athlete id is the identity,
 * and there is no password. The owner (the passkey) is not a user record and does not use this file.
 *
 * Redis:
 *   user:<userId>                  UserRecord
 *   user-by-strava:<athleteId>     the userId of that Strava athlete
 *   user-session:<userId>          a counter. A session cookie holds its value; "sign out everywhere" adds 1
 *   user-garmin:<userId>           the user's Garmin personal API key, sealed. Its own key, so no write of the record can restore or drop it
 *   signin-state:<nonce>           one-time OAuth state, 10 minutes
 */

export interface UserRecord {
  /** 24 hex characters, made here. Never from a request. */
  id: string;
  stravaAthleteId: number;
  firstName?: string;
  lastName?: string;
  /** Sealed JSON { accessToken, refreshToken }. */
  strava: string;
  /** Epoch seconds: the end of the access token. */
  stravaExpiresAt: number;
  /** IANA zone, from the browser. */
  timeZone?: string;
  planId?: string;
  createdAt: string;
  lastSeenAt?: string;
}

const USER_TTL_SEC = 5 * 365 * 24 * 60 * 60;
const SESSION_COOKIE = 'athlete_session';
const STATE_COOKIE = 'athlete_signin';
const SESSION_MAX_AGE_SEC = 60 * 24 * 60 * 60;
const STATE_TTL_SEC = 10 * 60;

const userKey = (id: string) => `user:${id}`;
const athleteKey = (athleteId: number) => `user-by-strava:${athleteId}`;
const stateKey = (nonce: string) => `signin-state:${nonce}`;
const sessionKey = (id: string) => `user-session:${id}`;

/** The session version of a user. It is not in the user record, so a write of the record cannot put an old one back. */
async function sessionVersion(id: string): Promise<number> {
  const value = Number(await getJson<number | string>(sessionKey(id)));
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

/** New accounts are off until the owner sets OS_SIGNUP=on. A merge of this code alone opens nothing. */
export function signupOpen(): boolean {
  return process.env.OS_SIGNUP?.trim().toLowerCase() === 'on' && !!sessionSecret();
}

/**
 * The secret of the session cookie. Only COOKIE_SECRET: with the passkey as the secret, each user would hold a
 * signature that lets them test passkey guesses offline.
 */
function sessionSecret(): string | null {
  const secret = process.env.COOKIE_SECRET?.trim();
  return secret && secret.length >= 16 ? secret : null;
}

function sign(payload: string): string | null {
  const secret = sessionSecret();
  return secret ? createHmac('sha256', secret).update(`athlete-session:${payload}`).digest('base64url') : null;
}

function safeEqual(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

function validZone(zone: unknown): string | undefined {
  if (typeof zone !== 'string' || !zone.trim() || zone.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone.trim() });
    return zone.trim();
  } catch {
    return undefined;
  }
}

export async function getUser(id: string): Promise<UserRecord | null> {
  if (!USER_ID_RE.test(id)) return null;
  const user = await getJson<UserRecord>(userKey(id));
  return user && user.id === id && typeof user.stravaAthleteId === 'number' ? user : null;
}

async function saveUser(user: UserRecord): Promise<void> {
  await setJson(userKey(user.id), user, USER_TTL_SEC);
}

function sealStrava(tokens: { access_token: string; refresh_token: string }): string {
  return sealToken(JSON.stringify({ accessToken: tokens.access_token, refreshToken: tokens.refresh_token }));
}

/** The user of a Strava athlete: the stored one with new tokens, or a new record. */
export async function upsertStravaUser(
  athlete: StravaAthleteProfile,
  tokens: { access_token: string; refresh_token: string; expires_at: number },
  timeZone?: string
): Promise<UserRecord> {
  if (!Number.isSafeInteger(athlete.id) || athlete.id <= 0) throw new Error('Strava gave no athlete id');
  const known = await getJson<string>(athleteKey(athlete.id));
  const old = typeof known === 'string' ? await getUser(known) : null;
  const zone = validZone(timeZone);
  const name = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 60) : undefined);
  const user: UserRecord = {
    ...(old ?? { id: randomBytes(12).toString('hex'), createdAt: new Date().toISOString() }),
    stravaAthleteId: athlete.id,
    firstName: name(athlete.firstname) ?? old?.firstName,
    lastName: name(athlete.lastname) ?? old?.lastName,
    strava: sealStrava(tokens),
    stravaExpiresAt: tokens.expires_at,
    timeZone: zone ?? old?.timeZone,
    lastSeenAt: new Date().toISOString(),
  };
  if (old) {
    await saveUser(user);
    // Each sign-in gives the index a new life, so it does not end before the record.
    await setJson(athleteKey(athlete.id), user.id, USER_TTL_SEC);
    return user;
  }
  // A first sign-in. Two at the same moment (two tabs) must end with one account: the index is read again after the
  // write, and the id it holds wins.
  await setJson(athleteKey(athlete.id), user.id, USER_TTL_SEC);
  const winner = await getJson<string>(athleteKey(athlete.id));
  const id = typeof winner === 'string' && USER_ID_RE.test(winner) ? winner : user.id;
  const record = { ...user, id };
  await saveUser(record);
  return record;
}

const garminKeyOf = (id: string) => `user-garmin:${id}`;

/** Stores the user's Garmin key (sealed here), or removes it with null. One write, with no read before it. */
export async function setUserGarminKey(userId: string, key: string | null): Promise<void> {
  if (!USER_ID_RE.test(userId)) return;
  if (key) await setJson(garminKeyOf(userId), sealToken(key), USER_TTL_SEC);
  else await deleteKeys(garminKeyOf(userId));
}

/** The sealed Garmin key of the user, or undefined. It is never sent to the browser. */
export async function getUserGarminKey(userId: string): Promise<string | undefined> {
  if (!USER_ID_RE.test(userId)) return undefined;
  const sealed = await getJson<string>(garminKeyOf(userId));
  return typeof sealed === 'string' && sealed ? sealed : undefined;
}

// The running form page of a user (a form record id). It has its own key, as the Garmin key has: a write of the
// user record cannot drop it, and a write of it cannot put old Strava tokens back.
const formKeyOf = (id: string) => `user-form:${id}`;
const FORM_ID_RE = /^[a-f0-9]{12}$/;

export async function getUserFormRecord(userId: string): Promise<string | undefined> {
  if (!USER_ID_RE.test(userId)) return undefined;
  const id = await getJson<string>(formKeyOf(userId));
  return typeof id === 'string' && FORM_ID_RE.test(id) ? id : undefined;
}

/**
 * Keeps the running form page of the user and gives the id that is stored after the write.
 * 'replace' is the id that the caller found to be dead (its record is gone); another stored id stays, so two
 * requests at the same time end with one page.
 */
export async function setUserFormRecord(userId: string, formRecordId: string, replace?: string): Promise<string> {
  if (!USER_ID_RE.test(userId) || !FORM_ID_RE.test(formRecordId)) throw new Error('Not a form record id');
  const held = await getUserFormRecord(userId);
  if (held && held !== replace) return held;
  await setJson(formKeyOf(userId), formRecordId, USER_TTL_SEC);
  return formRecordId;
}

/** Links a plan to the user. The plan must be a stored plan of this user: another plan is an error. */
export async function setUserPlanId(userId: string, planId: string): Promise<void> {
  if ((await getPlan(planId))?.ownerUserId !== userId) throw new Error('This plan does not belong to the user');
  const user = await getUser(userId);
  if (user) await saveUser({ ...user, planId });
}

/** Sets the zone of the user when the browser gives a valid one that differs. */
export async function setUserTimeZone(user: UserRecord, timeZone: unknown): Promise<UserRecord> {
  const zone = validZone(timeZone);
  if (!zone || zone === user.timeZone) return user;
  const fresh = (await getUser(user.id)) ?? user;
  const next = { ...fresh, timeZone: zone };
  await saveUser(next);
  return next;
}

/**
 * A Strava access token of the user. It is refreshed when it is near its end, and the new pair is stored:
 * Strava can change the refresh token on each refresh, so the user record is its only home.
 */
export async function userStravaToken(userId: string): Promise<string | null> {
  const user = await getUser(userId);
  if (!user) return null;
  let held: { accessToken?: string; refreshToken?: string } = {};
  try {
    held = JSON.parse(openToken(user.strava)) as typeof held;
  } catch {
    return null;
  }
  const now = Math.floor(Date.now() / 1000);
  if (held.accessToken && user.stravaExpiresAt - now > 300) return held.accessToken;
  if (!held.refreshToken) return null;
  const tokens = await refreshStravaToken(held.refreshToken);
  const fresh = (await getUser(userId)) ?? user;
  await saveUser({ ...fresh, strava: sealStrava(tokens), stravaExpiresAt: tokens.expires_at });
  return tokens.access_token;
}

/** Ends the stored access token, so the next read asks Strava for a new one. */
export async function endUserStravaAccess(userId: string): Promise<void> {
  const user = await getUser(userId);
  if (user && user.stravaExpiresAt > 0) await saveUser({ ...user, stravaExpiresAt: 0 });
}

// ---- Session cookie ----

/** `<userId>.<session version>.<expiresEpochSec>.<signature>` */
export async function setSessionCookie(user: UserRecord): Promise<void> {
  const expires = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC;
  const payload = `${user.id}.${await sessionVersion(user.id)}.${expires}`;
  const signature = sign(payload);
  if (!signature) throw new Error('COOKIE_SECRET is not set');
  (await cookies()).set(SESSION_COOKIE, `${payload}.${signature}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE_SEC,
    path: '/',
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** The signed-in user of this request, or null. The cookie is checked first, then the record. */
export async function getSessionUser(): Promise<UserRecord | null> {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  const [id, version, expires, signature] = parts;
  const expected = sign(`${id}.${version}.${expires}`);
  if (!expected || !safeEqual(signature, expected)) return null;
  if (!USER_ID_RE.test(id) || !/^\d+$/.test(version) || !/^\d+$/.test(expires)) return null;
  if (Number(expires) <= Math.floor(Date.now() / 1000)) return null;
  const [user, current] = await Promise.all([getUser(id), sessionVersion(id)]);
  return user && current === Number(version) ? user : null;
}

/** Signs the user out on every device: the stored version changes, so each cookie with the old one is dead. */
export async function endAllSessions(userId: string): Promise<void> {
  if (USER_ID_RE.test(userId)) await countAttempt(sessionKey(userId), USER_TTL_SEC);
}

export function actorOf(user: UserRecord, garminKey?: string): OsActor {
  return { kind: 'user', userId: user.id, planId: user.planId, timeZone: user.timeZone, garminKey };
}

// ---- One-time sign-in state ----

/**
 * Starts a sign-in: a random value that goes to Strava as `state`, stored for 10 minutes and tied to this browser
 * by a cookie. Without the tie, another person could make this browser finish their sign-in.
 */
export async function startSignin(timeZone?: string): Promise<string> {
  const nonce = randomBytes(24).toString('base64url');
  await setJson(stateKey(nonce), { timeZone: validZone(timeZone) ?? null }, STATE_TTL_SEC);
  (await cookies()).set(STATE_COOKIE, nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: STATE_TTL_SEC,
    path: '/api/auth/strava/signin',
  });
  return nonce;
}

/** Ends a sign-in state. Returns its data only when the state is known, unused and from this browser. */
export async function takeSignin(state: string | null): Promise<{ timeZone?: string } | null> {
  const jar = await cookies();
  const bound = jar.get(STATE_COOKIE)?.value;
  jar.delete({ name: STATE_COOKIE, path: '/api/auth/strava/signin' });
  if (!state || !bound || !/^[A-Za-z0-9_-]{20,64}$/.test(state) || !safeEqual(state, bound)) return null;
  const stored = await getJson<{ timeZone?: string | null }>(stateKey(state));
  await deleteKeys(stateKey(state));
  return stored ? { timeZone: stored.timeZone ?? undefined } : null;
}
