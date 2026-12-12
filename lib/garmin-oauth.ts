/**
 * Garmin Connect Developer Program (Activity API), so any athlete can link their own Garmin account.
 * This is apart from lib/garmin.ts, which uses the site owner's Personal API key and serves the owner only.
 *
 * It stays off until GARMIN_CLIENT_ID and GARMIN_CLIENT_SECRET are set. They come from the Garmin
 * Developer Portal after Garmin approves the app. The endpoint URLs below follow Garmin's OAuth 2.0
 * PKCE and Activity API specifications; each one can be changed with an env var, so check them
 * against the portal's documentation before you turn this on.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { GarminLink } from '@/lib/store';

const AUTH_URL = process.env.GARMIN_OAUTH_AUTHORIZE_URL || 'https://connect.garmin.com/oauth2Confirm';
const TOKEN_URL = process.env.GARMIN_OAUTH_TOKEN_URL || 'https://diauth.garmin.com/di-oauth2-service/oauth/token';
const API_BASE = (process.env.GARMIN_API_BASE_URL || 'https://apis.garmin.com').replace(/\/$/, '');
const REQUEST_TIMEOUT_MS = 20_000;
/** Refresh a little early, so a token doesn't expire in the middle of a download. */
const REFRESH_MARGIN_MS = 10 * 60 * 1000;
const DAY_SEC = 24 * 60 * 60;
/** Garmin limits one backfill request to 90 days. */
const BACKFILL_BLOCK_DAYS = 90;

export function garminConfigured(): boolean {
  return !!(process.env.GARMIN_CLIENT_ID && process.env.GARMIN_CLIENT_SECRET);
}

function clientId(): string {
  const id = process.env.GARMIN_CLIENT_ID;
  if (!id) throw new Error('GARMIN_CLIENT_ID is not set');
  return id;
}

function clientSecret(): string {
  const secret = process.env.GARMIN_CLIENT_SECRET;
  if (!secret) throw new Error('GARMIN_CLIENT_SECRET is not set');
  return secret;
}

/** Where Garmin sends the athlete back. It must match a redirect URL registered in the portal. */
export function garminRedirectUri(requestUrl: string): string {
  return process.env.GARMIN_REDIRECT_URI || new URL('/api/garmin/callback', requestUrl).href;
}

/** A PKCE verifier and its S256 challenge, plus a random state value. */
export function newGarminSignIn(): { state: string; verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { state: randomBytes(24).toString('base64url'), verifier, challenge };
}

export function garminAuthorizeUrl(state: string, challenge: string, redirectUri: string): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId(),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    redirect_uri: redirectUri,
    state,
  });
  return `${AUTH_URL}?${params}`;
}

// ---- Tokens, sealed at rest ----

function sealKey(): Buffer {
  const secret = process.env.GARMIN_TOKEN_SECRET || process.env.COOKIE_SECRET || process.env.PASSKEY;
  if (!secret) throw new Error('Set GARMIN_TOKEN_SECRET (or COOKIE_SECRET) to store Garmin tokens');
  return createHash('sha256').update(`garmin-token:${secret}`).digest();
}

/** AES-256-GCM, so a copy of the database alone can't be used to read anyone's Garmin data. */
export function sealToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sealKey(), iv);
  const body = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((part) => part.toString('base64url')).join('.');
}

export function openToken(sealed: string): string {
  const [iv, tag, body] = sealed.split('.').map((part) => Buffer.from(part, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', sealKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

type TokenResponse = {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  refresh_token_expires_in?: unknown;
};

async function tokenRequest(fields: Record<string, string>): Promise<Omit<GarminLink, 'userId' | 'connectedAt'>> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...fields }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Garmin token request failed (${res.status})`);
  const data = (await res.json()) as TokenResponse;
  if (typeof data.access_token !== 'string' || typeof data.refresh_token !== 'string') {
    throw new Error('Garmin token response has no tokens');
  }
  const now = Date.now();
  const seconds = (value: unknown, fallback: number) => (typeof value === 'number' && value > 0 ? value : fallback);
  return {
    accessToken: sealToken(data.access_token),
    refreshToken: sealToken(data.refresh_token),
    accessExpiresAt: now + seconds(data.expires_in, DAY_SEC) * 1000,
    refreshExpiresAt: now + seconds(data.refresh_token_expires_in, 90 * DAY_SEC) * 1000,
  };
}

export function exchangeGarminCode(code: string, verifier: string, redirectUri: string) {
  return tokenRequest({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });
}

/**
 * A usable access token for a link. When the stored one is close to expiry it is refreshed,
 * and `updated` holds the new link to save.
 */
export async function garminAccessToken(link: GarminLink): Promise<{ token: string; updated?: GarminLink }> {
  if (link.accessExpiresAt - Date.now() > REFRESH_MARGIN_MS) {
    return { token: openToken(link.accessToken) };
  }
  if (link.refreshExpiresAt <= Date.now()) throw new Error('Garmin link has expired; connect again');
  const fresh = await tokenRequest({ grant_type: 'refresh_token', refresh_token: openToken(link.refreshToken) });
  const updated = { ...link, ...fresh };
  return { token: openToken(updated.accessToken), updated };
}

// ---- Activity API ----

async function apiFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });
}

/** The Garmin user id behind a token. Pings name users by this id. */
export async function fetchGarminUserId(token: string): Promise<string> {
  const res = await apiFetch(`${API_BASE}/wellness-api/rest/user/id`, token, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Garmin user id request failed (${res.status})`);
  const { userId } = (await res.json()) as { userId?: unknown };
  if (typeof userId !== 'string' && typeof userId !== 'number') throw new Error('Garmin returned no user id');
  return String(userId);
}

/**
 * Asks Garmin to send the last `days` of activities. They arrive later as pings at /api/garmin/ping,
 * one request per 90-day block. A failed block is skipped; new runs still arrive after each sync.
 */
export async function requestGarminBackfill(token: string, days: number): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  for (let newest = 0; newest < days; newest += BACKFILL_BLOCK_DAYS) {
    const params = new URLSearchParams({
      summaryStartTimeInSeconds: String(now - Math.min(newest + BACKFILL_BLOCK_DAYS, days) * DAY_SEC),
      summaryEndTimeInSeconds: String(now - newest * DAY_SEC),
    });
    const res = await apiFetch(`${API_BASE}/wellness-api/rest/backfill/activities?${params}`, token);
    if (!res.ok && res.status !== 409) {
      console.error(`Garmin backfill request failed (${res.status})`);
    }
  }
}

/** Ends the link on Garmin's side, so Garmin stops sending this user's data. */
export async function deregisterGarminUser(token: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/wellness-api/rest/user/registration`, token, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(`Garmin deregistration failed (${res.status})`);
}

/** Only Garmin's own API host may be fetched from a ping, so a forged ping can't make the server fetch other URLs. */
export function isGarminCallbackUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    const api = new URL(API_BASE);
    return url.protocol === api.protocol && url.host === api.host;
  } catch {
    return false;
  }
}

/** One activity file named in a ping. */
export async function downloadGarminActivityFile(callbackUrl: string, token: string): Promise<Uint8Array> {
  if (!isGarminCallbackUrl(callbackUrl)) throw new Error('Not a Garmin API URL');
  const res = await apiFetch(callbackUrl, token, { headers: { Accept: 'application/octet-stream' } });
  if (!res.ok) throw new Error(`Garmin activity file request failed (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}
