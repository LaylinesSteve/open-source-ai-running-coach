import 'server-only';
import { ownerEnv } from '@/lib/os-actor';
import { createHash } from 'node:crypto';
import { openToken, sealToken } from '@/lib/garmin-oauth';
import { mergeGymClasses, needsDetail, parseDetailWorkout, parseListWorkout } from '@/lib/gym';
import {
  getGymAuth,
  getGymMonth,
  getGymState,
  getGymUpcoming,
  monthsBetween,
  setGymAuth,
  setGymMonth,
  setGymState,
  setGymUpcoming,
  withOsLock,
} from '@/lib/os-store';
import {
  GYM_SYNC,
  OS_DATE_RE,
  STREAMFIT_DEFAULT_API_BASE,
  type GymClass,
  type GymSyncResult,
  type GymSyncState,
  type StreamfitErrorCode,
  type StreamfitTokens,
} from '@/lib/os-types';

/**
 * StreamFit gym connector for the owner's own account. StreamFit has no public API,
 * so the requests run in sequence, with a pause, inside a small budget.
 * Auth is the token of the owner's own browser session (access-token, client, uid).
 * The Connect StreamFit bookmark sends it to the app (saveGymTokens), which stores it sealed in Redis.
 * The three STREAMFIT env values are the other way. A stored token is used before the env values.
 * The connector has no sign-in: StreamFit's sign-in (email or phone, PIN) needs a captcha token,
 * and this app does not get, pass or bypass a captcha.
 * No token goes into a log line, an error message or a response.
 */

export class StreamfitError extends Error {
  code: StreamfitErrorCode;
  status?: number;

  constructor(code: StreamfitErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'StreamfitError';
    this.code = code;
    this.status = status;
  }
}

const MSG = {
  notConfigured: 'StreamFit is not connected. Use the Connect StreamFit bookmark. The steps are under Connections.',
  signinUnsupported:
    'StreamFit sign-in needs a captcha, so the app cannot sign in with an email and PIN. Use the Connect StreamFit bookmark. The steps are under Connections.',
  authExpired: 'The StreamFit token has expired or was signed out. Connect again with the bookmark. The steps are under Connections.',
  tokenRejected: 'StreamFit did not accept this token. Sign in on the StreamFit site again, then click the bookmark again.',
  rateLimited: 'StreamFit asked for a pause. Progress is saved. Try again in some minutes.',
  upstream: 'StreamFit did not answer. Progress is saved. Try again later.',
  shape: 'StreamFit gave an answer that the connector does not know.',
  noSchedule: 'StreamFit has no class schedule for STREAMFIT_CHANNEL_ID. Check the value.',
} as const;

function env(name: string): string {
  // Every STREAMFIT_ value in env is the owner's gym account.
  return ownerEnv(name);
}

function envTokens(): StreamfitTokens | null {
  const accessToken = env('STREAMFIT_ACCESS_TOKEN');
  const client = env('STREAMFIT_CLIENT');
  const uid = env('STREAMFIT_UID');
  return accessToken && client && uid ? { accessToken, client, uid } : null;
}

/**
 * Where the token of the next sync comes from. 'saved' is the live token in Redis (the bookmark stores it);
 * it is used before the three env values ('env'). null: a sync cannot start.
 */
export async function streamfitAuthSource(): Promise<'saved' | 'env' | null> {
  try {
    const auth = await getGymAuth();
    const expired = typeof auth?.expiry === 'number' && auth.expiry * 1000 <= Date.now();
    if (auth?.sealed && !expired) return 'saved';
  } catch {
    // No store, so no stored token.
  }
  return envTokens() ? 'env' : null;
}

/**
 * 'token' when a sync can start: a stored token is still live, or the three env values are set.
 * The old email sign-in values do not count.
 */
export async function streamfitConfigured(): Promise<'token' | null> {
  return (await streamfitAuthSource()) ? 'token' : null;
}

/** The old email sign-in values are set and the token values are not. That sign-in cannot work (captcha). */
export function streamfitSignInOnly(): boolean {
  return !envTokens() && !!(env('STREAMFIT_EMAIL') || env('STREAMFIT_PASSWORD'));
}

/** The error of a sync that cannot start. With only the sign-in values, it explains the captcha. */
export function streamfitSetupError(): StreamfitError {
  return streamfitSignInOnly()
    ? new StreamfitError('signin_unsupported', MSG.signinUnsupported)
    : new StreamfitError('not_configured', MSG.notConfigured);
}

export function streamfitChannelId(): string | null {
  const id = env('STREAMFIT_CHANNEL_ID');
  return /^\d+$/.test(id) ? id : null;
}

function apiBase(): string {
  const base = env('STREAMFIT_API_BASE').replace(/\/+$/, '');
  // The tokens go to this host, so only an https address is accepted.
  return /^https:\/\/[^\s]+$/.test(base) ? base : STREAMFIT_DEFAULT_API_BASE;
}

/**
 * A mark for the pasted env values that got a 401. The values themselves are not stored.
 * All three values make the mark, so a corrected client or uid is tried again.
 */
function tokenMark(tokens: StreamfitTokens): string {
  return createHash('sha256')
    .update(`${tokens.accessToken}\n${tokens.client}\n${tokens.uid}`)
    .digest('hex')
    .slice(0, 8);
}

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function addDays(ymd: string, days: number): string {
  const date = new Date(`${ymd}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---- Requests and auth ----

type AuthSource = 'cache' | 'env';

interface Session {
  tokens: StreamfitTokens;
  source: AuthSource;
  /** Epoch seconds, from the 'expiry' header. */
  expiry?: number;
  /** The sealed text of this session in os:gym:auth. Absent: this session is not stored. */
  sealed?: string;
}

interface Ctx {
  base: string;
  state: GymSyncState;
  budget: { requests: number; deadline: number };
  /** Requests sent in this call. The pause comes before each request after the first. */
  sent: number;
  session: Session | null;
  /** Methods that failed in this call. A method is tried one time. */
  dropped: Set<AuthSource>;
}

type ApiResult = { kind: 'ok'; body: unknown } | { kind: 'budget' } | { kind: 'missing'; status: number };

function budgetLeft(ctx: Ctx): boolean {
  return ctx.budget.requests > 0 && Date.now() < ctx.budget.deadline;
}

async function send(ctx: Pick<Ctx, 'base' | 'budget' | 'sent'>, path: string, init: RequestInit): Promise<Response> {
  if (ctx.sent > 0) await sleep(GYM_SYNC.gapMs);
  ctx.sent += 1;
  ctx.budget.requests -= 1;
  try {
    return await fetch(ctx.base + path, {
      ...init,
      cache: 'no-store',
      // Near the deadline the timeout is shorter, so the call ends before the route's time limit.
      signal: AbortSignal.timeout(
        Math.min(GYM_SYNC.requestTimeoutMs, Math.max(3000, ctx.budget.deadline - Date.now() + 3000))
      ),
    });
  } catch {
    // Network error or timeout. The cause is not passed on, because it can contain the request.
    throw new StreamfitError('upstream', MSG.upstream);
  }
}

/** An expiry value as epoch seconds. undefined when the value is not a time. */
function expirySeconds(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return undefined;
  // A value this large is in milliseconds.
  return Math.floor(value > 1e11 ? value / 1000 : value);
}

/** The 'expiry' header of devise_token_auth: epoch seconds. undefined when the answer has none. */
function headerExpiry(res: Response): number | undefined {
  const raw = res.headers.get('expiry')?.trim();
  return expirySeconds(raw ? Number(raw) : undefined);
}

function authHeaders(session: Session): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'access-token': session.tokens.accessToken,
    client: session.tokens.client,
    uid: session.tokens.uid,
    'token-type': 'Bearer',
  };
  if (session.expiry) headers.expiry = String(session.expiry);
  return headers;
}

/** The JSON body of an answer. A cut connection is an upstream error. A body that is not JSON is a shape error. */
async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch (e) {
    if (e instanceof SyntaxError) throw new StreamfitError('shape', MSG.shape, res.status);
    throw new StreamfitError('upstream', MSG.upstream, res.status);
  }
}

async function saveSession(session: Session): Promise<void> {
  const sealed = sealToken(JSON.stringify(session.tokens));
  await setGymAuth({
    sealed,
    ...(session.expiry ? { expiry: session.expiry } : {}),
    savedAt: new Date().toISOString(),
  });
  session.sealed = sealed;
}

/**
 * Keep the end of life of the token in use, for the Connections panel.
 * An answer with no 'expiry' header changes nothing for the same token. For another token the old date goes.
 */
function trackExpiry(state: GymSyncState, session: Session): void {
  const mark = tokenMark(session.tokens);
  if (session.expiry) {
    state.tokenExpiresAt = new Date(session.expiry * 1000).toISOString();
    state.tokenExpiresMark = mark;
  } else if (state.tokenExpiresMark !== mark) {
    delete state.tokenExpiresAt;
    delete state.tokenExpiresMark;
  }
}

async function cachedSession(): Promise<Session | null> {
  const auth = await getGymAuth();
  if (!auth) return null;
  try {
    if (typeof auth.expiry === 'number' && auth.expiry * 1000 <= Date.now()) throw new Error('expired');
    const tokens = JSON.parse(openToken(auth.sealed)) as Partial<StreamfitTokens>;
    if (typeof tokens.accessToken !== 'string' || typeof tokens.client !== 'string' || typeof tokens.uid !== 'string') {
      throw new Error('bad cache');
    }
    if (!tokens.accessToken || !tokens.client || !tokens.uid) throw new Error('bad cache');
    return {
      tokens: { accessToken: tokens.accessToken, client: tokens.client, uid: tokens.uid },
      source: 'cache',
      expiry: auth.expiry,
      sealed: auth.sealed,
    };
  } catch {
    // An expired cache, or one sealed with an old secret, is of no use.
    await setGymAuth(null);
    return null;
  }
}

/** The next auth method that did not fail: the stored token, then the pasted tokens. There is no sign-in. */
async function nextSession(ctx: Ctx): Promise<Session> {
  if (!ctx.dropped.has('cache')) {
    const cached = await cachedSession();
    if (cached) return cached;
  }
  const pasted = envTokens();
  if (pasted && !ctx.dropped.has('env') && ctx.state.envTokenDead !== tokenMark(pasted)) {
    return { tokens: pasted, source: 'env' };
  }
  throw new StreamfitError('auth_expired', MSG.authExpired, 401);
}

/** Drop the method that got a 401, so the next call does not try it again. */
async function dropSession(ctx: Ctx): Promise<void> {
  const session = ctx.session;
  ctx.session = null;
  if (!session) return;
  ctx.dropped.add(session.source);
  // The stored copy of this session is of no use now. Another stored token stays: the owner can save
  // a new one with the bookmark while this sync runs.
  if (session.sealed && (await getGymAuth())?.sealed === session.sealed) await setGymAuth(null);
  const pasted = envTokens();
  if (session.source === 'env' && pasted) ctx.state.envTokenDead = tokenMark(pasted);
  // The end date of a dead token must not show as "valid until".
  if (ctx.state.tokenExpiresMark === tokenMark(session.tokens)) {
    delete ctx.state.tokenExpiresAt;
    delete ctx.state.tokenExpiresMark;
  }
}

/**
 * devise_token_auth can give a new token in a response. The connector uses it from then on.
 * It is stored for the pasted tokens too: after a change of token the pasted one is dead, and the next call
 * reads os:gym:auth first.
 */
async function adoptToken(session: Session, res: Response): Promise<void> {
  if (takeNewToken(session, res)) await saveSession(session);
}

/** Put the newer token of a response into the session. false when the response has none. */
function takeNewToken(session: Session, res: Response): boolean {
  const next = res.headers.get('access-token')?.trim();
  if (!res.ok || !next || next === session.tokens.accessToken) return false;
  session.tokens = {
    accessToken: next,
    client: res.headers.get('client')?.trim() || session.tokens.client,
    uid: res.headers.get('uid')?.trim() || session.tokens.uid,
  };
  session.expiry = headerExpiry(res) ?? session.expiry;
  return true;
}

/**
 * One GET with auth. A 401 drops the auth method and tries the next method; each method is tried one time.
 * 'budget' means the request was not sent. 'missing' is a 4xx that is not an auth or rate error.
 */
async function api(ctx: Ctx, path: string): Promise<ApiResult> {
  if (!budgetLeft(ctx)) return { kind: 'budget' };
  // Two methods exist, so two attempts is the maximum.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!ctx.session) ctx.session = await nextSession(ctx);
    const session = ctx.session;
    const res = await send(ctx, path, { method: 'GET', headers: authHeaders(session) });

    if (res.status === 401) {
      await res.body?.cancel().catch(() => {});
      await dropSession(ctx);
      continue;
    }
    if (res.status === 429) throw new StreamfitError('rate_limited', MSG.rateLimited, 429);
    if (res.status >= 500) throw new StreamfitError('upstream', MSG.upstream, res.status);
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { kind: 'missing', status: res.status };
    }
    await adoptToken(session, res);
    // Each answer with auth carries the 'expiry' header. A server-side fetch reads it; a browser often cannot.
    session.expiry = headerExpiry(res) ?? session.expiry;
    trackExpiry(ctx.state, session);
    return { kind: 'ok', body: await readJson(res) };
  }
  throw new StreamfitError('auth_expired', MSG.authExpired, 401);
}

function shapeError(result: { kind: 'missing'; status: number } | null): StreamfitError {
  return new StreamfitError('shape', MSG.shape, result?.status);
}

/** The `data` array of a list endpoint. null when the budget is used. */
async function getList(ctx: Ctx, path: string): Promise<{ rows: unknown[]; body: Obj } | null> {
  const result = await api(ctx, path);
  if (result.kind === 'budget') return null;
  if (result.kind === 'missing') throw shapeError(result);
  if (!isObj(result.body) || !Array.isArray(result.body.data)) throw shapeError(null);
  return { rows: result.body.data, body: result.body };
}

/**
 * The `data` object of GET /workouts/{id}. 'missing' when the class is not there for this account.
 * null for an answer without a `data` object: that is one bad class, so it must not stop the sync.
 */
async function getDetail(ctx: Ctx, id: number): Promise<Obj | null | 'budget' | 'missing'> {
  const result = await api(ctx, `/workouts/${id}`);
  if (result.kind !== 'ok') return result.kind;
  return isObj(result.body) && isObj(result.body.data) ? result.body.data : null;
}

async function getUserId(ctx: Ctx): Promise<number | null> {
  const result = await api(ctx, '/auth/validate_token');
  if (result.kind === 'budget') return null;
  if (result.kind === 'missing') throw shapeError(result);
  const id = userIdOf(result.body);
  if (id === null) throw shapeError(null);
  return id;
}

/** The user id in the body of GET /auth/validate_token. null when the body has none. */
function userIdOf(body: unknown): number | null {
  const raw = isObj(body) ? (isObj(body.data) ? body.data.id : body.id) : undefined;
  const id = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  return typeof id === 'number' && Number.isFinite(id) ? id : null;
}

/** The next page of a list. null at the end. The fallback is for an answer without pagination data. */
function nextPageOf(body: Obj, page: number, rowCount: number): number | null {
  if (rowCount === 0) return null;
  const pagination = body.pagination;
  if (isObj(pagination)) {
    const next = pagination.next_page;
    if (next === null) return null;
    if (typeof next === 'number' && Number.isFinite(next) && next > page) return next;
  }
  return rowCount >= GYM_SYNC.perPage ? page + 1 : null;
}

// ---- Sync ----

function mostFrequent(values: string[]): string | undefined {
  const counts = new Map<string, number>();
  let best: string | undefined;
  for (const value of values) {
    if (!value) continue;
    const n = (counts.get(value) ?? 0) + 1;
    counts.set(value, n);
    if (best === undefined || n > (counts.get(best) ?? 0)) best = value;
  }
  return best;
}

/** A class that used all its tries has no programme. This stops more tries. */
function settleDetail(c: GymClass, nowMs: number): GymClass {
  if (c.detailTries < GYM_SYNC.detailTries) return c;
  const pastHidden = c.detail === 'hidden' && c.attended && Date.parse(c.startAt) < nowMs;
  return c.detail === 'none' || pastHidden ? { ...c, detail: 'empty' } : c;
}

async function runSync(opts: { today: string; light?: boolean }): Promise<GymSyncResult> {
  const light = !!opts.light;
  const today = OS_DATE_RE.test(opts.today) ? opts.today : new Date().toISOString().slice(0, 10);
  const limit = light ? GYM_SYNC.light : GYM_SYNC.full;
  const state = await getGymState();
  const ctx: Ctx = {
    base: apiBase(),
    state,
    budget: { requests: limit.requests, deadline: Date.now() + limit.ms },
    sent: 0,
    session: null,
    dropped: new Set(),
  };

  const months = new Map<string, GymClass[]>();
  const changed = new Set<string>();
  let added = 0;
  let detailed = 0;
  let upcomingCount = 0;
  let upcomingKnown = false;
  let warning: string | undefined;
  let scheduleMissing = false;
  let fatal: StreamfitError | null = null;
  /** Classes that got a detail fetch in this call. One call uses one try of a class. */
  const tried = new Set<number>();

  const month = async (ym: string): Promise<GymClass[]> => {
    let classes = months.get(ym);
    if (!classes) {
      classes = await getGymMonth(ym);
      months.set(ym, classes);
    }
    return classes;
  };

  /** Merge attended rows into their months. Returns the number of new ids. */
  const mergeAttended = async (classes: GymClass[]): Promise<number> => {
    const groups = new Map<string, GymClass[]>();
    for (const c of classes) {
      const ym = c.date.slice(0, 7);
      groups.set(ym, [...(groups.get(ym) ?? []), c]);
    }
    let fresh = 0;
    for (const [ym, incoming] of groups) {
      const stored = await month(ym);
      const ids = new Set(stored.map((c) => c.id));
      fresh += new Set(incoming.filter((c) => !ids.has(c.id)).map((c) => c.id)).size;
      const merged = mergeGymClasses(stored, incoming);
      if (JSON.stringify(merged) !== JSON.stringify(stored)) {
        months.set(ym, merged);
        changed.add(ym);
      }
    }
    added += fresh;
    return fresh;
  };

  const replaceClass = (c: GymClass) => {
    const ym = c.date.slice(0, 7);
    months.set(ym, (months.get(ym) ?? []).map((row) => (row.id === c.id ? c : row)));
    changed.add(ym);
  };

  /** One page of the attended list. null when the budget is used. */
  const attendedPage = async (userId: number, page: number) => {
    const list = await getList(
      ctx,
      `/workouts_users/${userId}/recents_attendings?page=${page}&per_page=${GYM_SYNC.perPage}`
    );
    if (!list) return null;
    const parsed = list.rows
      .map((row) => parseListWorkout(row, true))
      .filter((c): c is GymClass => c !== null);
    // Canceled rows parse to null by design. Other rows that all fail show a changed API.
    const allCanceled = list.rows.every((row) => isObj(row) && row.canceled === true);
    if (list.rows.length > 0 && parsed.length === 0 && !allCanceled) throw shapeError(null);
    const fresh = await mergeAttended(parsed);
    const pagination = list.body.pagination;
    if (isObj(pagination) && typeof pagination.total_count === 'number' && Number.isFinite(pagination.total_count)) {
      state.totalCount = pagination.total_count;
    }
    return { parsed: parsed.length, fresh, next: nextPageOf(list.body, page, list.rows.length) };
  };

  const loaded = (): GymClass[] =>
    [...months.values()].flat().sort((a, b) => b.startAt.localeCompare(a.startAt));

  const updateUsual = () => {
    const newest = loaded()
      .filter((c) => c.attended)
      .slice(0, 30);
    if (newest.length === 0) return;
    state.timeZone = newest[0].timeZone;
    state.usualName = mostFrequent(newest.map((c) => c.name)) ?? state.usualName;
    state.usualStart = mostFrequent(newest.map((c) => c.startLocal)) ?? state.usualStart;
  };

  /** Detail fetches for a list of classes, in the given order. false when the budget is used. */
  const fetchDetails = async (classes: GymClass[]): Promise<boolean> => {
    for (const c of classes) {
      if (tried.has(c.id)) continue;
      let data: Awaited<ReturnType<typeof getDetail>>;
      try {
        data = await getDetail(ctx, c.id);
      } catch (e) {
        // A 5xx for this class uses one try. A class that fails each time then becomes 'empty'
        // and does not block the classes after it in later calls.
        if (e instanceof StreamfitError && e.code === 'upstream' && (e.status ?? 0) >= 500) {
          tried.add(c.id);
          replaceClass(settleDetail(parseDetailWorkout(null, c, new Date().toISOString()), Date.now()));
        }
        throw e;
      }
      if (data === 'budget') return false;
      tried.add(c.id);
      detailed += 1;
      const nowIso = new Date().toISOString();
      const next =
        data === 'missing'
          ? { ...c, sections: [], detail: 'empty' as const, detailTries: GYM_SYNC.detailTries, detailAt: nowIso }
          : parseDetailWorkout(data, c, nowIso);
      replaceClass(settleDetail(next, Date.now()));
    }
    return true;
  };

  const steps = async () => {
    // 1. The user id.
    if (typeof state.userId !== 'number') {
      const userId = await getUserId(ctx);
      if (userId === null) return;
      state.userId = userId;
    }
    const userId = state.userId;

    // 2. Head: the newest attended classes.
    for (let page = 1; ; ) {
      const head = await attendedPage(userId, page);
      if (!head) return;
      // Page 1 is also the first page of the history import, so it is not read two times.
      if (page === 1 && !state.backfill.done && state.backfill.nextPage <= 1) {
        state.backfill = head.next === null ? { nextPage: 1, done: true } : { nextPage: head.next, done: false };
        break;
      }
      // More than one page of new classes: read on until a page has a known class.
      if (!state.backfill.done || head.next === null || head.parsed === 0 || head.fresh < head.parsed) break;
      page = head.next;
    }
    updateUsual();

    // 3. Schedule: the programmed class of each of the next days.
    const channelId = streamfitChannelId();
    const before = await getGymUpcoming();
    upcomingCount = before?.classes?.length ?? 0;
    upcomingKnown = true;
    // The list row says if the owner has a place, and that can change at any time: the list is read in each sync
    // (1 request). Only the detail fetches wait for the fresh time in a light sync.
    const fresh =
      !!before &&
      Date.now() - Date.parse(before.detailAt ?? before.fetchedAt) < GYM_SYNC.upcomingFreshMs &&
      before.classes?.find((c) => c.date === today)?.detail === 'full';
    const skipDetail = light && fresh;
    if (channelId) {
      const from = today;
      const to = addDays(today, GYM_SYNC.upcomingDays);
      const result = await api(ctx, `/channels/${channelId}/calendar_workouts?start_at=${from}&end_at=${to}`);
      if (result.kind === 'budget') return;
      if (result.kind === 'missing') {
        // A wrong channel id must not stop the sync of the attended classes, so it is not a `warning`.
        scheduleMissing = true;
      } else {
        if (!isObj(result.body) || !Array.isArray(result.body.data)) throw shapeError(null);
        const rows = result.body.data
          .map((row) => parseListWorkout(row, false))
          .filter((c): c is GymClass => c !== null && c.date >= from && c.date <= to)
          .sort((a, b) => a.startAt.localeCompare(b.startAt));
        const days = new Map<string, GymClass[]>();
        for (const c of rows) days.set(c.date, [...(days.get(c.date) ?? []), c]);
        const picks: GymClass[] = [];
        for (const date of [...days.keys()].sort()) {
          const day = days.get(date) ?? [];
          // A class that the owner has a place in comes first. Else the usual class, as a guess of the one to show.
          const pick =
            day.find((c) => c.registered === true) ??
            day.find((c) => c.name === state.usualName && c.startLocal === state.usualStart) ??
            day.find((c) => c.name === state.usualName) ??
            day[0];
          // Sections from an earlier fetch stay when the new row has none.
          const prev = before?.classes?.find((c) => c.id === pick.id);
          picks.push(prev ? mergeGymClasses([prev], [pick])[0] : pick);
        }
        const tomorrow = addDays(today, 1);
        for (let i = 0; i < picks.length; i++) {
          const pick = picks[i];
          if ((pick.date !== today && pick.date !== tomorrow) || pick.detail === 'full') continue;
          // A pick that is new for its day (for example a class the owner got a place in) gets its detail now.
          if (skipDetail && before?.classes?.some((c) => c.id === pick.id)) continue;
          const data = await getDetail(ctx, pick.id);
          if (data === 'budget') break;
          if (data !== 'missing') picks[i] = parseDetailWorkout(data, pick, new Date().toISOString());
        }
        const nowIso = new Date().toISOString();
        const detailAt = skipDetail ? (before?.detailAt ?? before?.fetchedAt ?? nowIso) : nowIso;
        await setGymUpcoming({ fetchedAt: nowIso, detailAt, from, to, classes: picks });
        upcomingCount = picks.length;
      }
    }

    // 4. Details of the recent classes.
    const cutoff = addDays(today, -GYM_SYNC.recentDays);
    await Promise.all(monthsBetween(cutoff, addDays(today, 1)).map(month));
    const recent = loaded().filter((c) => c.date >= cutoff && needsDetail(c));
    if (!(await fetchDetails(recent))) return;
    if (light) return;

    // 5. History import, from the saved page.
    while (!state.backfill.done) {
      const page = Math.max(1, state.backfill.nextPage);
      const result = await attendedPage(userId, page);
      if (!result) return;
      state.backfill = result.next === null ? { nextPage: page, done: true } : { nextPage: result.next, done: false };
    }

    // 6. Details of all other classes, newest first. state.pending names the months, so no scan is necessary.
    const pendingMonths = new Set([
      ...Object.keys(state.pending).filter((ym) => state.pending[ym] > 0),
      ...changed,
    ]);
    for (const ym of [...pendingMonths].sort().reverse()) {
      const rest = [...(await month(ym))].sort((a, b) => b.startAt.localeCompare(a.startAt)).filter(needsDetail);
      if (!(await fetchDetails(rest))) return;
      // A month with no work left must not stay in state.pending.
      if (state.pending[ym]) changed.add(ym);
    }
  };

  try {
    try {
      await steps();
      state.lastOkAt = new Date().toISOString();
      // The call did not stop, but the page must show the wrong channel id as an error.
      if (scheduleMissing) state.lastError = { code: 'shape', message: MSG.noSchedule, at: state.lastOkAt };
      else delete state.lastError;
    } catch (e) {
      if (!(e instanceof StreamfitError)) throw e;
      state.lastError = { code: e.code, message: e.message, at: new Date().toISOString() };
      // A busy or slow StreamFit is not an error of the owner: the call ends with a warning.
      if (e.code === 'rate_limited' || e.code === 'upstream') warning = e.message;
      else fatal = e;
    }
  } finally {
    // 7. Progress is saved in each case, also after an error.
    updateUsual();
    for (const ym of changed) {
      const classes = months.get(ym) ?? [];
      const pending = classes.filter(needsDetail).length;
      if (pending > 0) state.pending[ym] = pending;
      else delete state.pending[ym];
      await setGymMonth(ym, classes);
    }
    state.pendingDetails = Object.values(state.pending).reduce((sum, n) => sum + n, 0);
    state.stored += added;
    state.lastSyncAt = new Date().toISOString();
    await setGymState(state);
  }
  if (fatal) throw fatal;

  if (!upcomingKnown) upcomingCount = (await getGymUpcoming())?.classes?.length ?? 0;
  return {
    added,
    detailed,
    stored: state.stored,
    ...(state.totalCount !== undefined ? { totalCount: state.totalCount } : {}),
    pendingDetails: state.pendingDetails,
    backfillDone: state.backfill.done,
    upcoming: upcomingCount,
    done: state.backfill.done && state.pendingDetails === 0,
    auth: 'token',
    ...(warning ? { warning } : {}),
  };
}

/**
 * One sync call. A full call also imports the history; the caller repeats it until `done` is true.
 * 'locked' means another gym sync runs now.
 */
export async function syncGym(opts: { today: string; light?: boolean }): Promise<GymSyncResult | 'locked'> {
  if (!(await streamfitConfigured())) throw streamfitSetupError();
  return withOsLock('gym', () => runSync(opts));
}

// ---- Connect and disconnect (the bookmark) ----

/** Tries to get the sync lock before the state is written without it, and the pause between two tries. */
const TOKEN_LOCK = { tries: 5, waitMs: 2000 } as const;

/**
 * Check the token values of the owner's StreamFit browser session, then store them sealed in Redis.
 * The check is one request: GET /auth/validate_token. A 401 throws 'auth_expired' and stores nothing.
 * A stored token is used before the env values. `expiry` is epoch seconds, from the web app; the header of the answer wins.
 */
export async function saveGymTokens(
  input: StreamfitTokens & { expiry?: number }
): Promise<{ tokenExpiresAt?: string; userId?: number }> {
  const session: Session = {
    tokens: { accessToken: input.accessToken, client: input.client, uid: input.uid },
    source: 'cache',
    expiry: expirySeconds(input.expiry),
  };
  const net = { base: apiBase(), budget: { requests: 1, deadline: Date.now() + GYM_SYNC.requestTimeoutMs }, sent: 0 };
  const res = await send(net, '/auth/validate_token', { method: 'GET', headers: authHeaders(session) });
  if (res.status === 401) {
    await res.body?.cancel().catch(() => {});
    throw new StreamfitError('auth_expired', MSG.tokenRejected, 401);
  }
  if (res.status === 429) throw new StreamfitError('rate_limited', MSG.rateLimited, 429);
  if (res.status >= 500) throw new StreamfitError('upstream', MSG.upstream, res.status);
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new StreamfitError('shape', MSG.shape, res.status);
  }
  // A 200 without the user is not the answer of validate_token, so nothing is stored.
  const userId = userIdOf(await readJson(res));
  if (userId === null) throw new StreamfitError('shape', MSG.shape, res.status);

  // StreamFit can give a newer token in the answer. That token is the one to store.
  takeNewToken(session, res);
  // The token is live, so an end date in the past is wrong data and is not kept.
  const live = [headerExpiry(res), session.expiry].find((sec) => sec !== undefined && sec * 1000 > Date.now());
  session.expiry = live;

  const write = async () => {
    await saveSession(session);
    const state = await getGymState();
    // The env values get a new try, and the old error was of the old token.
    delete state.envTokenDead;
    delete state.lastError;
    state.userId = userId;
    trackExpiry(state, session);
    await setGymState(state);
  };
  // A sync that runs now writes its own copy of the state at its end, so this write waits for the sync lock.
  // After the last try it writes without the lock: the token must not be lost.
  for (let attempt = 1; ; attempt++) {
    if ((await withOsLock('gym', write)) !== 'locked') break;
    if (attempt >= TOKEN_LOCK.tries) {
      await write();
      break;
    }
    await sleep(TOKEN_LOCK.waitMs);
  }

  return {
    ...(session.expiry ? { tokenExpiresAt: new Date(session.expiry * 1000).toISOString() } : {}),
    userId,
  };
}

/** Remove the stored token ("Disconnect"). The env values stay in use when they are set. */
export async function clearGymTokens(): Promise<void> {
  await setGymAuth(null);
  const state = await getGymState();
  if (!state.tokenExpiresAt && !state.tokenExpiresMark) return;
  // The end date was of the removed token. The next sync sets it again for the token in use.
  delete state.tokenExpiresAt;
  delete state.tokenExpiresMark;
  await setGymState(state);
}
