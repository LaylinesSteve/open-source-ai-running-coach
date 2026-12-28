/**
 * Fitness OS shared contract.
 *
 * All Fitness OS modules import their shared types and constants from this file:
 * the StreamFit gym connector, the unified training log, the coach context, and the /app/os page.
 * Types and constants only. No logic and only type imports, so client components can import it too.
 */

import type { LoadSnapshot } from './load-types';
import type { RecoverySnapshot } from './recovery-types';

// ---------------------------------------------------------------------------
// Redis keys. All values are JSON, written with setJson from lib/store.ts.
// The OS is an owner singleton (as form:data is), so the keys have no record id.
// ---------------------------------------------------------------------------

export const OS_KEYS = {
  /** GymAuthCache. The token that the Connect StreamFit bookmark sent, or a newer token that StreamFit gave in a response. Sealed with sealToken. */
  gymAuth: 'os:gym:auth',
  /** GymSyncState. */
  gymState: 'os:gym:state',
  /** GymUpcoming. One programmed class for each of the next days. */
  gymUpcoming: 'os:gym:upcoming',
  /** GymIntents. The owner's own choice for a class day: 'yes' or 'no'. */
  gymIntent: 'os:gym:intent',
  /** Prefix. Add 'YYYY-MM' (the month of GymClass.date). Value: GymClass[] of attended classes. */
  gymMonth: 'os:gym:',
  /** OsStravaAuth. Used only when the Strava token comes from STRAVA_REFRESH_TOKEN. */
  stravaAuth: 'os:strava:auth',
  /** OsStravaState. */
  stravaState: 'os:strava:state',
  /** Prefix. Add 'YYYY-MM' (the month of StravaEntry.date). Value: StravaEntry[]. */
  stravaMonth: 'os:strava:',
  /** OsLinks. Dedupe decisions the owner made by hand. */
  links: 'os:links',
  /** TodayNotes (source 'ai' only). An old install can still hold an OsBrief here; readers treat that as absent. */
  brief: 'os:brief',
  /** OsChatMessage[]. */
  chat: 'os:chat',
} as const;

/** A month shard key ends with this shape, so it cannot collide with 'auth', 'state', 'upcoming' or 'intent'. */
export const OS_MONTH_RE = /^\d{4}-\d{2}$/;
export const OS_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const DAY = 24 * 60 * 60;

export const OS_TTL_SEC = {
  /** Month shards, sync state and links. Old months are not written again, so they need a long life. */
  log: 5 * 365 * DAY,
  gymAuth: 60 * DAY,
  gymUpcoming: 14 * DAY,
  gymIntent: 30 * DAY,
  stravaAuth: 365 * DAY,
  brief: 7 * DAY,
  chat: 365 * DAY,
} as const;

/** Keys for countAttempt(key, ttlSec) from lib/store.ts. */
export const OS_COUNTERS = {
  gymLock: 'os-lock:gym',
  stravaLock: 'os-lock:strava',
  gymSync: 'os-gym-sync',
  gymToken: 'os-gym-token',
  osSync: 'os-sync',
} as const;

export const OS_LIMITS = {
  /** A sync lock frees itself after this time if the holder stops. */
  lockSec: 90,
  /** POST /api/os/gym/sync calls in one hour. */
  gymSyncPerHour: 40,
  /** POST /api/os/gym/token calls in one hour. Each call sends one request to StreamFit. */
  gymTokenPerHour: 10,
  /** POST /api/os/sync calls in one minute. */
  osSyncPerMinute: 6,
} as const;

// ---------------------------------------------------------------------------
// StreamFit gym connector
// ---------------------------------------------------------------------------

export const STREAMFIT_DEFAULT_API_BASE = 'https://api.streamfit.com/api/v1';

/** The hosts of the StreamFit web app. The Connect StreamFit bookmark reads the token only on these hosts. */
export const STREAMFIT_WEB_HOSTS: readonly string[] = ['go.streamfitness.live', 'go.streamfit.com'];

/** The page that the bookmark opens. The token values are in the URL fragment, which the server does not get. */
export const GYM_CONNECT_PATH = '/app/os/connect';

/** BroadcastChannel name. The connect page tells an open /app/os tab that the stored token changed. The message has no token. */
export const GYM_TOKEN_CHANNEL = 'os-gym-token';

export const GYM_SYNC = {
  perPage: 50,
  /** Pause between two StreamFit requests. */
  gapMs: 300,
  requestTimeoutMs: 15_000,
  /** Budget of one full sync call (the history import loop). */
  full: { requests: 45, ms: 40_000 },
  /** Budget of one light sync call (page open and the Sync button). */
  light: { requests: 12, ms: 15_000 },
  /** Detail fetches of one class before the connector stops trying. */
  detailTries: 4,
  /** Classes this new get their detail before the history import continues. */
  recentDays: 14,
  /** The schedule covers today to today plus this number of days. */
  upcomingDays: 6,
  /** A light sync does not fetch the details of the schedule again inside this time. The list is read each time. */
  upcomingFreshMs: 30 * 60 * 1000,
} as const;

export const GYM_LIMITS = {
  sections: 16,
  name: 80,
  title: 120,
  text: 2000,
  score: 80,
  movement: 60,
} as const;

/** The three scaling levels of the same metcon. Section titles: PERFORMANCE, FITNESS +, FITNESS. */
export type GymLevel = 'performance' | 'fitness_plus' | 'fitness';
export const GYM_LEVELS: readonly GymLevel[] = ['performance', 'fitness_plus', 'fitness'];
export const GYM_LEVEL_LABELS: Record<GymLevel, string> = {
  performance: 'Performance',
  fitness_plus: 'Fitness +',
  fitness: 'Fitness',
};
export const DEFAULT_GYM_LEVEL: GymLevel = 'performance';

/** info: stimulus notes and announcements. The coach does not get info sections. */
export type GymSectionKind = 'warmup' | 'strength' | 'metcon' | 'cooldown' | 'info' | 'other';
export type GymScoreType = 'time' | 'rounds_reps' | 'weight' | 'other';

export interface GymSection {
  /** StreamFit section id. */
  id: number;
  /** Plain text, max GYM_LIMITS.title. */
  title: string;
  /** Plain text made from the section's HTML description, max GYM_LIMITS.text. Never coach_notes. */
  text: string;
  kind: GymSectionKind;
  /** Set on the three metcon scaling sections only. */
  level?: GymLevel;
  scoreTypes: GymScoreType[];
  /** From scores[].personal_record.movement_name, for example "Back Squat". */
  movement?: string;
  timer?: { type: string; rounds?: number; work?: string; rest?: string };
  /** The owner's own score as short text. Best effort: the API shape of user_scores is not known. */
  myScore?: string;
  /** The owner's best lift for this section's movement, from user_prs, for example "1RM 277.5 lb, 2RM 235 lb". */
  myPr?: string;
}

/**
 * none: only the list row is stored. full: sections are stored.
 * hidden: the gym did not show the sections at fetch time. empty: an attended class with no sections after all tries.
 */
export type GymDetailState = 'none' | 'full' | 'hidden' | 'empty';

export interface GymClass {
  /** StreamFit workout id. */
  id: number;
  name: string;
  classType?: string;
  /** timezone_date: the local day of the class, YYYY-MM-DD. */
  date: string;
  /** scheduled_at, UTC ISO. */
  startAt: string;
  /** end_at, UTC ISO. When the API gives none: startAt plus durationMin. */
  endAt: string;
  /** IANA zone of the class, for example "America/Chicago". */
  timeZone: string;
  /** Wall time of the start in timeZone, "HH:MM". */
  startLocal: string;
  durationMin: number;
  inPerson?: boolean;
  /** true: from the attended list. false: a schedule row (a programmed class). */
  attended: boolean;
  /** The owner has a place in this class in StreamFit. A waitlist place is false. Absent: StreamFit did not say. */
  registered?: boolean;
  /** Max GYM_LIMITS.sections. Never sections with is_coach_only. */
  sections: GymSection[];
  detail: GymDetailState;
  /** ISO time of the last detail fetch. */
  detailAt?: string;
  detailTries: number;
}

export type LegLoad = 'heavy' | 'moderate' | 'light';

/** The owner's own choice for the class of one day. It comes before the StreamFit registration. */
export type GymIntent = 'yes' | 'no';
/** Date 'YYYY-MM-DD' to the choice. Only dates near today stay (GYM_INTENT_DAYS). */
export type GymIntents = Record<string, GymIntent>;
/** A choice stays from this number of days before today to this number of days after today. */
/** 6 days back: a "yes" stays for the week, so the gym-day rule counts it against the number of the week. */
export const GYM_INTENT_DAYS = { back: 6, ahead: 14 } as const;

/**
 * What a class is for the owner on its day (classPlan in lib/gym.ts).
 * done: attended. planned: the owner said yes. declined: the owner said no.
 * available: on the gym's schedule only. An available class is not a session of the day.
 */
export type GymPlan = 'done' | 'planned' | 'declined' | 'available';

/**
 * The app's own view of a class that the owner has no choice for (lib/gym-picks.ts).
 * pick true: the class fits the run plan of the week, so the page suggests it. pick false: the page shows it as a quiet line.
 * 'reason' is a short text for the owner, with no period: "Rest day on your run plan", "Long run tomorrow".
 */
export interface GymPick {
  pick: boolean;
  reason: string;
}
/** Date 'YYYY-MM-DD' to the pick. Only the dates with an 'available' class of today or a later day. */
export type GymPicks = Record<string, GymPick>;

/** The three token values of devise_token_auth. This object is what GymAuthCache.sealed holds as JSON. */
export interface StreamfitTokens {
  accessToken: string;
  client: string;
  uid: string;
}

export interface GymAuthCache {
  /** sealToken(JSON.stringify(StreamfitTokens)). */
  sealed: string;
  /** From the 'expiry' response header, epoch seconds. */
  expiry?: number;
  savedAt: string;
}

/**
 * signin_unsupported: only the email sign-in values are set. StreamFit's sign-in needs a captcha, so the app has no sign-in.
 * signin_failed, signin_limited and signin_shape are old codes. No code writes them now; stored state can still hold them.
 */
export type StreamfitErrorCode =
  | 'not_configured'
  | 'auth_expired'
  | 'signin_unsupported'
  | 'signin_failed'
  | 'signin_limited'
  | 'signin_shape'
  | 'rate_limited'
  | 'upstream'
  | 'shape';

export interface GymSyncState {
  /** From GET /auth/validate_token. */
  userId?: number;
  /** Zone of the newest class. The OS uses it for "today" when OS_TIME_ZONE is not set. */
  timeZone?: string;
  lastSyncAt?: string;
  lastOkAt?: string;
  /** pagination.total_count of the attended list. */
  totalCount?: number;
  /** Attended classes in the month shards. */
  stored: number;
  /** Month 'YYYY-MM' to the number of classes in it that still need a detail fetch. */
  pending: Record<string, number>;
  /** Sum of pending. */
  pendingDetails: number;
  /** Cursor of the first read of all list pages. */
  backfill: { nextPage: number; done: boolean };
  /** The most frequent class name and start time of the last 30 attended classes. They pick the class of a schedule day. */
  usualName?: string;
  usualStart?: string;
  /** First 8 hex chars of the SHA-256 of an env access token that got a 401, so it is not tried again. */
  envTokenDead?: string;
  /** ISO time when the token in use stops working, from the 'expiry' response header. Absent: not known. */
  tokenExpiresAt?: string;
  /** The mark (as envTokenDead) of the token that tokenExpiresAt is for. */
  tokenExpiresMark?: string;
  lastError?: { code: StreamfitErrorCode; message: string; at: string };
}

export const EMPTY_GYM_STATE: GymSyncState = {
  stored: 0,
  pending: {},
  pendingDetails: 0,
  backfill: { nextPage: 1, done: false },
};

export interface GymUpcoming {
  fetchedAt: string;
  /** Time of the last detail pass. A light sync reads the list more often than the details. */
  detailAt?: string;
  from: string;
  to: string;
  /** One class for each day at most (the picked class), oldest first. attended is false. */
  classes: GymClass[];
}

export interface GymSyncResult {
  /** New attended classes stored in this call. */
  added: number;
  /** Detail fetches that this call made. */
  detailed: number;
  stored: number;
  totalCount?: number;
  pendingDetails: number;
  backfillDone: boolean;
  /** Classes in os:gym:upcoming after this call. */
  upcoming: number;
  /** backfillDone and pendingDetails is 0. The history import loop stops when this is true. */
  done: boolean;
  auth: 'token';
  /** Set when the call stopped early (429, 5xx, timeout). Progress is saved. */
  warning?: string;
}

// ---------------------------------------------------------------------------
// Strava copy for the OS
// ---------------------------------------------------------------------------

export const STRAVA_SYNC = {
  perPage: 200,
  /** Days of history that the first sync reads. */
  firstWindowDays: 365,
  /** Each later sync reads this number of days again, so edits and deletes on Strava are repaired. */
  overlapDays: 14,
  /** Detail requests (for calories) in one sync. */
  detailPerSync: 10,
  /** Only gym-like activities this new get a detail request. */
  detailWindowDays: 60,
  /** A gym-like row from before the description field gets a new detail request when it is this new. */
  noteBackfillDays: 14,
  /** The athlete often writes the description after the upload: a row this new is read again ... */
  noteFreshDays: 2,
  /** ... when its last detail request is this old. */
  noteFreshMs: 3 * 60 * 60 * 1000,
  /** Characters of the description that stay. */
  noteMax: 300,
} as const;

/** One Strava activity, all sport types, in the units the repo uses (miles, feet, seconds). */
export interface StravaEntry {
  id: number;
  name: string;
  /** sport_type || type, raw, for example "WeightTraining", "Crossfit", "TrailRun". */
  sportType: string;
  /** start_date_local.slice(0, 10). */
  date: string;
  /** start_date, UTC ISO. */
  startAt: string;
  /** Wall time from start_date_local, "HH:MM". */
  startLocal?: string;
  /** Miles, 2 decimals. */
  distanceMi: number;
  movingSec?: number;
  elapsedSec?: number;
  elevationFt?: number;
  avgHr?: number;
  maxHr?: number;
  /** Strava relative effort (suffer_score). */
  sufferScore?: number;
  /** From the detail endpoint only. */
  calories?: number;
  /** A manual Strava entry: its start time is not a measured time. */
  manual?: boolean;
  /** ISO time of the detail fetch. Set even when the detail had no calories. */
  detailAt?: string;
  /** The athlete's own description of the session, from the detail endpoint, max STRAVA_SYNC.noteMax. Gym-like rows only. */
  note?: string;
  /** 2 when the detail fetch read the description. Absent on a row from before that field. */
  detailV?: 2;
}

export interface OsStravaAuth {
  /** sealToken(JSON.stringify({ accessToken, refreshToken })). */
  sealed: string;
  /** Epoch seconds. */
  expiresAt: number;
  /** A short hash of the STRAVA_REFRESH_TOKEN value that made these tokens. Absent in a cache from before this field. */
  envMark?: string;
}

export interface OsStravaState {
  lastSyncAt?: string;
  /** ISO time of the last sync that read the full first window again. */
  lastFullAt?: string;
  /** Start (epoch seconds) of the newest stored activity. */
  newestStartEpoch?: number;
  source?: StravaSource;
  lastError?: string;
}

/**
 * The text for a 401 or 403 on the Strava activities list, by the source of the token.
 * env: the refresh token from Strava's API settings page has the scope 'read' only.
 */
/** Where a Strava token comes from: the owner's plan, the owner's env value, or the account of a user. */
export type StravaSource = 'plan' | 'env' | 'user';

export const STRAVA_DENIED_TEXT: Record<StravaSource, string> = {
  env: 'The Strava token can read your profile but not your activities. Link a plan that has Strava connected (OS_PLAN_ID), or create a refresh token with the activity:read_all scope.',
  plan: 'The Strava connection of the linked plan has expired. Open the plan and connect Strava again.',
  user: 'Strava did not let the app read your activities. Connect Strava again and keep the activity box ticked.',
};

export interface StravaSyncResult {
  source: StravaSource;
  fetched: number;
  added: number;
  updated: number;
  removed: number;
  /** Detail requests made for calories. */
  detailed: number;
}

// ---------------------------------------------------------------------------
// Unified training log (derived on each read, never stored)
// ---------------------------------------------------------------------------

/** Thresholds of the gym class against Strava dedupe. */
export const DEDUPE = {
  /** The class window is [startAt - padSec, endAt + padSec]. */
  padSec: 20 * 60,
  /** Time rule, gym-like sport: the overlap is this long, or minOverlapShare of the activity. */
  minOverlapSec: 10 * 60,
  minOverlapShare: 0.5,
  /** Time rule, other sport: the activity is at least this long. */
  otherMinSec: 15 * 60,
  /** Day rule: the activity lasts between these two values. */
  dayMinSec: 15 * 60,
  dayMaxSec: 120 * 60,
  /** Day rule: the start of the activity is this near to the class start, unless the activity is manual. */
  dayMaxGapSec: 4 * 60 * 60,
  /** In-app strength session against Strava: minimum overlap. */
  strengthMinOverlapSec: 10 * 60,
} as const;

/** Strava sport types (lower case, no spaces) that can be the watch copy of a gym class or strength session. */
export const GYM_LIKE_SPORTS: readonly string[] = [
  'weighttraining',
  'crossfit',
  'workout',
  'highintensityintervaltraining',
];

export type EntrySource = 'strava' | 'gym' | 'strength';
/** 'yoga' is yoga, Pilates and other mobility work: recovery work, not a hard day. */
export type EntryKind = 'run' | 'gym' | 'strength' | 'yoga' | 'ride' | 'walk' | 'other';

/** One in-app strength session, with its summary made at read time. */
export interface StrengthEntry {
  workoutId: string;
  /** The workout title, or "Strength session" when the workout was deleted. */
  title: string;
  date: string;
  /** Epoch ms. */
  startedAt?: number;
  finishedAt?: number;
  rows: { name: string; text: string }[];
  volumeLb: number;
  notes?: string;
}

/** A pair that the owner marked as two different sessions. It never merges. */
export interface OsLinks {
  splits: { gymId: number; stravaId: number }[];
}

export interface TrainingEntry {
  /** 'gym:<class id>' | 'strava:<activity id>' | 'strength:<workoutId>:<date>'. A merged entry uses the gym or strength id. */
  id: string;
  /** Local day, YYYY-MM-DD. */
  date: string;
  /** UTC ISO. */
  startAt?: string;
  /** "HH:MM". */
  startLocal?: string;
  kind: EntryKind;
  title: string;
  /** Two items when a Strava copy was merged in. */
  sources: EntrySource[];
  /** How the Strava copy was matched. Absent on an entry with one source. */
  match?: 'time' | 'day';
  durationSec?: number;
  distanceMi?: number;
  elevationFt?: number;
  avgHr?: number;
  maxHr?: number;
  calories?: number;
  sufferScore?: number;
  gym?: GymClass;
  strava?: StravaEntry;
  strength?: StrengthEntry;
}

/** One number of the Running form tab. The values are text, with the decimals of the form page. */
export interface OsFormMetric {
  label: string;
  unit: string;
  value: string;
  /** The change from the first weeks to the last weeks, with its sign: "+3" or "-0.4". Absent with too few weeks. */
  change?: string;
  /** The Monday of the first week of the comparison, YYYY-MM-DD. */
  since?: string;
}

/** The running form data of the account, in short. The full tool is at 'href'. */
export interface OsFormSummary {
  /** The form page of the account. null for a signed-in user who has no form page yet. */
  href: string | null;
  /** Runs with form data in the last 6 months. */
  runs: number;
  /** The day of the newest run with form data. */
  lastRun?: string;
  /** The pace of the comparison: "9:00–9:59". Absent when the runs have no pace parts. */
  pace?: string;
  metrics: OsFormMetric[];
  /** The newest video form check. */
  video?: { date: string; view: 'side' | 'rear'; items: { label: string; unit: string; value: string; typical: string }[] };
}

/** One Monday to Sunday week of the long-run ladder. All distances are miles with one decimal. */
export interface OsLadderWeek {
  /** The Monday, YYYY-MM-DD. */
  weekStart: string;
  /** The number of the plan week. Absent for a week that is not in the plan. */
  num?: number;
  /** The longest run in the log. The parts of one run that was saved as two activities count as one run. 0 with no run. */
  longMi: number;
  /** The day of that run. */
  longDate?: string;
  /** The run miles of the day of the longest run plus the day before it or after it, whichever has more. Never less than longMi. */
  pairMi: number;
  /** The longest planned run of the week. In the race week, the race. Absent when the plan gives no day in miles. */
  planLongMi?: number;
  /** The planned miles of the long-run day plus the day next to it with more miles. Absent in the race week. */
  planPairMi?: number;
  race?: boolean;
  taper?: boolean;
}

/** The long-run ladder: the weeks of the plan (and some weeks before it), or the last weeks for an athlete with no plan. */
export interface OsLadder {
  /** The length of the race, or of the goal distance from the setup. Absent when the page knows neither. */
  raceMiles?: number;
  /** In order, oldest first. */
  weeks: OsLadderWeek[];
}

/** One Monday to Sunday week of load. */
export interface WeekLoad {
  /** The Monday, YYYY-MM-DD. */
  weekStart: string;
  runMi: number;
  runSec: number;
  runElevFt: number;
  gymSessions: number;
  gymSec: number;
  strengthSessions: number;
  strengthSec: number;
  otherSec: number;
  /** Each merged session counts one time. */
  totalSec: number;
}

// ---------------------------------------------------------------------------
// Owner page snapshot, today's notes and chat
// ---------------------------------------------------------------------------

export const OS_VIEW = {
  /** Days of entries in the snapshot. */
  entryDays: 28,
  loadWeeks: 8,
  /** Days in one GET /api/os/log page. */
  logPageDays: 28,
  chatStored: 40,
  chatSent: 20,
  messageMax: 4000,
  /** The page starts a sync when the data is older than this. */
  autoSyncMs: 3 * 60 * 60 * 1000,
} as const;

/** localStorage key for the scaling level the owner selected on the page. */
export const OS_LEVEL_STORAGE_KEY = 'os-gym-level';

export interface OsPlannedDay {
  dist: string;
  notes: string;
  long?: boolean;
  coachTip?: string;
}

export interface OsPlanInfo {
  id: string;
  raceName: string;
  raceDate: string;
  distance?: string;
  totalWeeks: number;
  /** Plan week of today. 0 before week 1. Larger than totalWeeks after the race. */
  weekNum: number;
  /** The page of the 3D race course of this plan (/race/<id>), when one was made. */
  courseUrl?: string;
  /** The race link of the plan, for the course form. */
  raceUrl?: string;
  /** The current week's goal text, for example "32 mi". */
  weekMiles?: string;
  weekPhase?: string;
  /** The lowest miles that meet the goal of the current week, and the middle of its goal. For the chart of the plan. */
  weekGoalMin?: number;
  weekGoalMid?: number;
  /** The current week is the race week. */
  weekRace?: boolean;
  /** true when the plan id is in GARMIN_PLAN_IDS. The plan coach gets gym data only then. */
  private: boolean;
}

export interface OsWeekDay {
  date: string;
  /** 'Mon' to 'Sun'. */
  day: string;
  planned: OsPlannedDay | null;
  /** The programmed class of today or a later day, from the schedule. null for past days. */
  gym: GymClass | null;
  /** The plan state of 'gym'. Absent when 'gym' is null. Only 'planned' is a session to come. */
  gymPlan?: GymPlan;
  /** A row of the training plan names the gym for this day. */
  planGym?: boolean;
  entries: TrainingEntry[];
}

/** One week of the linked plan before or after the current week: a page of the Plan tab. */
export interface OsPlanWeek {
  /** Plan week number, from 1. */
  num: number;
  /** The week's goal text, for example "32 mi". */
  miles?: string;
  phase?: string;
  /** The lowest miles that meet the week's goal, and the middle of the goal ("30–34 mi" gives 30 and 32). For the chart of the plan. */
  goalMin?: number;
  goalMid?: number;
  raceWeek?: boolean;
  /** Monday to Sunday, 7 items. A later week has no logged entries. A past week has short entries: title, miles, time. */
  days: OsWeekDay[];
}

/** Legacy. The value that 'os:brief' held before Today's notes. Not written any more. */
export interface OsBrief {
  /** The day the brief is for. */
  date: string;
  /** Changes when the inputs of the brief change. */
  signature: string;
  text: string;
  at: string;
}

/**
 * Today's notes: short lines for the day, one for each topic. An absent field has nothing to say.
 * source 'rules': built with no AI from the plan, the class and the watch. source 'ai': the same fields, written by the coach.
 */
export interface TodayNotes {
  /** The day the notes are for. */
  date: string;
  /** ISO time. */
  generatedAt: string;
  /** Changes when the inputs of the notes change (see notesSignature in lib/os-coach.ts). */
  signature: string;
  headline: string;
  run?: string;
  gym?: string;
  /** The sessions in today's log that are not a run and not today's class. From the rules only. */
  done?: string;
  recovery?: string;
  fuel?: string;
  /** What to watch for today. */
  watch?: string;
  source: 'ai' | 'rules';
}

/** The owner's best lift for one movement, from the newest gym class that shows it. */
export interface OsLift {
  movement: string;
  /** For example "1RM 277.5 lb, 2RM 235 lb". */
  best: string;
}

export const OS_LIFTS_MAX = 20;

/** Same shape as CoachChatMessage in lib/store.ts. */
export interface OsChatMessage {
  role: 'user' | 'assistant';
  content: string;
  at: string;
}

export interface OsStatus {
  hasStore: boolean;
  /** GEMINI_API_KEY is set. */
  aiEnabled: boolean;
  gym: {
    /** 'token': the three token values are set, or a stored token is live. */
    configured: 'token' | null;
    /** A live token is stored in Redis (the bookmark). It is used before the env values. Disconnect removes it. */
    saved?: boolean;
    /** Only the old email sign-in values are set. That sign-in needs a captcha, so the gym is not connected. */
    signInOnly?: boolean;
    /** ISO time when the gym token stops working. Absent: not known. */
    tokenExpiresAt?: string;
    /** STREAMFIT_CHANNEL_ID is set (needed for the schedule). */
    channel: boolean;
    lastSyncAt?: string;
    stored: number;
    totalCount?: number;
    pendingDetails: number;
    backfillDone: boolean;
    upcomingAt?: string;
    lastError?: { code: StreamfitErrorCode; message: string; at: string };
  };
  strava: {
    source: StravaSource | null;
    lastSyncAt?: string;
    lastError?: string;
  };
}

/** The plan details that the coach can use and that the user can add after the first plan. */
export interface OsPlanProfile {
  raceName?: string;
  raceDate?: string;
  raceUrl?: string;
  targetTime?: string;
  trainingDaysPerWeek?: number;
  /** Run days: 'Mon' to 'Sun'. */
  preferredDays?: string[];
  longRunDay?: string;
  preferredTimeOfDay?: string;
  trailVsRoad?: string;
  injuriesOrLimitations?: string;
  age?: number;
  additionalInfo?: string;
}

/** The fields of OsPlanProfile that count for the "Plan fit" meter. */
export const PLAN_FIT_FIELDS = ['targetTime', 'trainingDaysPerWeek', 'preferredDays', 'longRunDay', 'preferredTimeOfDay', 'trailVsRoad', 'injuriesOrLimitations', 'age'] as const;

export interface OsSnapshot {
  /** The owner's local day. */
  today: string;
  timeZone: string;
  /** From STREAMFIT_LEVEL. The page uses it until the owner selects a level. */
  gymLevel: GymLevel;
  plan: OsPlanInfo | null;
  plannedToday: OsPlannedDay | null;
  /** The plan rows of the days next to today. They can be in another plan week, so 'week' does not always hold them. */
  plannedYesterday?: OsPlannedDay | null;
  plannedTomorrow?: OsPlannedDay | null;
  /** The class attended today, else the programmed class for today. */
  gymToday: GymClass | null;
  /** The plan state of gymToday. null when there is no class today. */
  gymTodayPlan?: GymPlan | null;
  /** The owner's choices for the class days near today. */
  gymIntent: GymIntents;
  /** Dates (YYYY-MM-DD) on which a row of the linked training plan names the gym. Information only: it does not make a class planned. */
  gymPlanDates?: string[];
  /** The gym days that the app suggests, from the stored choices and the STREAMFIT_LEVEL level. The page makes its own copy with the live choices. */
  gymPicks?: GymPicks;
  /** A signed-in user with no plan: what the "Build my plan" card starts with. distance is absent when the goal is not a race. */
  planOffer?: { distance?: string; ultraMiles?: number };
  /** A signed-in user with a plan: the details that "Tune your plan" collects. */
  planProfile?: OsPlanProfile;
  /** The race of the plan as a block for the coach prompts (lib/race-context.ts). Absent when the plan has no race of the race list. */
  raceBrief?: string;
  /** The running form numbers as text for the coach chat: watch data by month and the saved video checks. Set only for the chat, never for the page. */
  formBrief?: string;
  /** The weekdays (0 Monday to 6 Sunday) that a signed-in user picked for the gym in the setup. The gym-day rule picks from them. */
  gymDays?: number[];
  /** 'user': the page is for a signed-in user, not the owner. The owner setup texts (env names) do not show. */
  account?: 'user';
  /** The run goal of this week in miles, for a user with no plan. From the onboarding. */
  weekGoalMiles?: number;
  /** Monday to Sunday of the current week, 7 items. */
  week: OsWeekDay[];
  /** The plan weeks after the current week, in order. Absent when no plan is linked or the plan has no later week. */
  planWeeks?: OsPlanWeek[];
  /** The plan weeks before the current week, in order. Absent when the plan has no past week. */
  pastWeeks?: OsPlanWeek[];
  /** The long-run ladder of the Trends tab. Absent when the read failed. */
  ladder?: OsLadder;
  /** The id of the strength record of the owner (OS_STRENGTH_ID), when it exists: its sessions are in the log. For the Strength tab. */
  strengthId?: string;
  /** The short view of the running form data, for the Running form tab. Absent when the read failed. */
  form?: OsFormSummary;
  /** OS_VIEW.loadWeeks items, oldest first. The last item is the current week. */
  load: WeekLoad[];
  /** The last OS_VIEW.entryDays days, newest first. */
  entries: TrainingEntry[];
  links: OsLinks;
  /** Garmin recovery. { configured: false, recent: [] } when Garmin is not set up or the read failed. */
  recovery: RecoverySnapshot;
  /** The training-load model (fitness, fatigue, form). null when the log is empty or the read failed. Not the weekly hours of 'load'. */
  training: LoadSnapshot | null;
  /** Max OS_LIFTS_MAX items. */
  lifts?: OsLift[];
  /** The stored coach notes when their signature matches the day's inputs, else the rule notes. Never empty. */
  notes: TodayNotes;
  chat: OsChatMessage[];
  status: OsStatus;
}

// ---------------------------------------------------------------------------
// API shapes. All OS routes need the PASSKEY cookie (hasAccess() from lib/auth.ts).
// ---------------------------------------------------------------------------

/** Body of each error response. The HTTP status carries the class of the error. */
export interface OsApiError {
  error: string;
  code?: StreamfitErrorCode | 'locked' | 'no_store' | 'no_strava' | 'no_ai' | 'limit' | 'token_rejected' | 'bad_request' | 'forbidden';
}

/** POST /api/os/gym/token. The token values of the owner's StreamFit browser session. */
export interface GymTokenRequest {
  accessToken: string;
  client: string;
  uid: string;
  /** Epoch seconds, digits. The 'expiry' value of the StreamFit web app. */
  expiry?: string;
}
/** The answer never has a token value. */
export interface GymTokenResponse {
  ok: true;
  /** ISO time. Absent when StreamFit gave no end date. */
  tokenExpiresAt?: string;
  userId?: number;
}

/** POST /api/os/gym/sync */
export interface GymSyncRequest {
  today?: string;
  /** true: the small budget, no history import. */
  light?: boolean;
}
export type GymSyncResponse = { ok: true } & GymSyncResult;

export type OsSyncPart<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string };

/** POST /api/os/sync */
export interface OsSyncRequest {
  today?: string;
}
export interface OsSyncResponse {
  ok: true;
  syncedAt: string;
  strava: OsSyncPart<StravaSyncResult>;
  gym: OsSyncPart<GymSyncResult>;
  /** Garmin recovery data. Absent when GARMIN_PERSONAL_API_KEY is not set. */
  recovery?: { ok: boolean; days?: number; error?: string };
}

/** GET /api/os/log?before=YYYY-MM-DD */
export interface OsLogResponse {
  /** Entries with a date before 'before', newest first, one page of OS_VIEW.logPageDays days. */
  entries: TrainingEntry[];
  /** Value for the next 'before'. null when the page had no entries. */
  nextBefore: string | null;
}

/** POST /api/os/links */
export interface OsLinksRequest {
  action: 'split' | 'unsplit';
  gymId: number;
  stravaId: number;
}
export interface OsLinksResponse {
  ok: true;
  links: OsLinks;
}

/** POST /api/os/gym/intent. intent null removes the choice of that date. */
export interface OsGymIntentRequest {
  date: string;
  intent: GymIntent | null;
  today?: string;
}
export interface OsGymIntentResponse {
  ok: true;
  /** The new map of choices. */
  intents: GymIntents;
}

/** POST /api/os/brief */
export interface OsBriefRequest {
  today?: string;
  force?: boolean;
}
export interface OsBriefResponse {
  ok: true;
  notes: TodayNotes;
  /** true: the stored notes, with no AI call. */
  cached: boolean;
}

/** POST /api/os/chat (DELETE clears the thread and returns { ok: true }). */
export interface OsChatRequest {
  message: string;
  today?: string;
}
export interface OsChatResponse {
  ok: true;
  reply: string;
  history: OsChatMessage[];
}
