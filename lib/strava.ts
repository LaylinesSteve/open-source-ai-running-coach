const STRAVA_OAUTH = 'https://www.strava.com/oauth';
const STRAVA_API = 'https://www.strava.com/api/v3';

export function getStravaAuthUrl(state: string, redirectUri: string): string {
  const clientId = process.env.NEXT_PUBLIC_STRAVA_CLIENT_ID || process.env.STRAVA_CLIENT_ID;
  if (!clientId) throw new Error('Strava client ID not configured');
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'read,activity:read_all',
    state,
    approval_prompt: 'force',
  });
  return `${STRAVA_OAUTH}/authorize?${params.toString()}`;
}

export interface StravaAthleteProfile {
  id: number;
  firstname?: string;
  lastname?: string;
  username?: string;
}

export async function exchangeStravaCode(
  code: string,
  redirectUri: string
): Promise<{
  access_token: string;
  refresh_token: string;
  expires_at: number;
  athlete?: StravaAthleteProfile;
}> {
  const clientId = process.env.STRAVA_CLIENT_ID;
  const clientSecret = process.env.STRAVA_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('Strava credentials not configured');

  const res = await fetch(`${STRAVA_OAUTH}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Strava token exchange failed: ${err}`);
  }

  const data = await res.json();
  const athlete = data.athlete
    ? {
        id: data.athlete.id as number,
        firstname: data.athlete.firstname as string | undefined,
        lastname: data.athlete.lastname as string | undefined,
        username: data.athlete.username as string | undefined,
      }
    : undefined;
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at,
    athlete,
  };
}

export async function refreshStravaToken(
  refreshToken: string
): Promise<{ access_token: string; refresh_token: string; expires_at: number }> {
  const clientId = process.env.STRAVA_CLIENT_ID;
  const clientSecret = process.env.STRAVA_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('Strava credentials not configured');

  const res = await fetch(`${STRAVA_OAUTH}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Strava refresh failed: ${err}`);
  }

  const data = await res.json();
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at,
  };
}

export async function fetchStravaActivities(
  accessToken: string,
  perPage = 100,
  options?: { after?: number; before?: number; strict?: boolean }
): Promise<StravaActivity[]> {
  const activities: StravaActivity[] = [];
  let page = 1;
  const params = new URLSearchParams({ per_page: String(perPage), page: '1' });
  if (options?.after != null) params.set('after', String(options.after));
  if (options?.before != null) params.set('before', String(options.before));
  while (true) {
    params.set('page', String(page));
    const res = await fetch(
      `${STRAVA_API}/athlete/activities?${params.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) {
      // A strict caller must not store a partial list as if it were complete.
      // The status goes with the error, so a caller can tell an auth failure from the other failures.
      if (options?.strict) {
        throw Object.assign(new Error('Strava activities request failed (' + res.status + ')'), { status: res.status });
      }
      break;
    }
    const data = await res.json();
    if (!Array.isArray(data)) {
      if (options?.strict) throw new Error('Strava activities response was not a list');
      break;
    }
    if (data.length === 0) break;
    activities.push(...data);
    // A short page is not always the last page, so a strict caller reads on to the first empty page.
    if (data.length < perPage && !options?.strict) break;
    page++;
  }
  return activities;
}

/** One activity with its detail fields (the list endpoint has no calories). Null when Strava refuses the request. */
export async function fetchStravaActivity(accessToken: string, id: number): Promise<StravaActivity | null> {
  const res = await fetch(`${STRAVA_API}/activities/${id}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data && typeof data === 'object' ? (data as StravaActivity) : null;
}

export interface StravaActivity {
  id: number;
  /** Legacy activity category (still present on many responses). */
  type: string;
  /** Preferred categorization when present (Strava API). */
  sport_type?: string;
  name: string;
  start_date: string;
  /** Start time in the athlete's timezone; its date is the day they'd say they ran. */
  start_date_local?: string;
  distance?: number;
  moving_time?: number;
  total_elevation_gain?: number;
  elapsed_time?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  /** Strava relative effort. */
  suffer_score?: number;
  /** Detail endpoint only. */
  calories?: number;
  /** Detail endpoint only: the athlete's own text. */
  description?: string | null;
  /** Entered by hand, so the start time is not a measured time. */
  manual?: boolean;
}

/** Label shown in UI / logs (sport_type is usually more specific). */
export function stravaActivityLabel(a: Pick<StravaActivity, 'sport_type' | 'type'>): string {
  const raw = (a.sport_type || a.type || 'Activity').trim();
  return raw.replace(/([a-z])([A-Z])/g, '$1 $2');
}

/**
 * Whether this activity should count toward planned *running* mileage and weekly run totals.
 * Other activities are still synced and shown with their type.
 */
export function countsTowardRunningVolume(activityType?: string): boolean {
  if (activityType == null || activityType === '') return true;
  const key = activityType.replace(/\s+/g, '').toLowerCase();
  const allowed = new Set(['run', 'trailrun', 'virtualrun', 'treadmill']);
  return allowed.has(key);
}
