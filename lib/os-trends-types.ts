/**
 * The contract of the extra Trends cards of the Athlete OS.
 *
 * Types and constants only, with type imports only, so client components can import it.
 * Two routes fill these types, and the Trends tab reads them when it first shows:
 *   GET  /api/os/trends      -> OsTrends      (the log of one year and the recovery days; no outside call)
 *   POST /api/os/run-detail  -> OsRunDetails  (numbers from the Strava streams of single runs; kept in Redis)
 * The other new cards (fitness to race day, season timeline) use the snapshot of the page only.
 */

import type { EntryKind } from './os-types';

// ---------------------------------------------------------------------------
// The year: one read of the training log.
// ---------------------------------------------------------------------------

/**
 * How far back the year cards look, in days, today included. More than one year, so that the ghost run of
 * "12 months ago" has its full window of six weeks around that date.
 */
export const YEAR_DAYS = 400;
/** The sport split looks at this many days, today included. */
export const SPORT_SPLIT_DAYS = 90;

/** One day with training. Days with no training are not in the list. */
export type YearDay = {
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** Minutes of all training of the day, rounded. */
  min: number;
  /** Miles run on the day, 1 decimal. Not set on a day with no run. */
  runMi?: number;
};

/** One run. A run that two devices recorded, or that was saved in parts, is in the list as it is in the log. */
export type YearRun = {
  /** The id of the log entry, for example 'strava:123'. */
  id: string;
  date: string;
  title: string;
  /** Miles, 2 decimals. Always above 0. */
  mi: number;
  /** Moving time in seconds. Always above 0. */
  sec: number;
  /** Average heart rate, when the watch gave one. */
  hr?: number;
  elevFt?: number;
};

export type OsYear = {
  /** First and last day of the window, YYYY-MM-DD. `to` is today. */
  from: string;
  to: string;
  /** Oldest first. */
  days: YearDay[];
  /** Oldest first. */
  runs: YearRun[];
  /** Seconds of training by kind over the last SPORT_SPLIT_DAYS days. A kind with no training is not set. */
  sport90: Partial<Record<EntryKind, number>>;
};

// ---------------------------------------------------------------------------
// Recovery days, for the readiness score and the HRV and resting heart rate lines.
// ---------------------------------------------------------------------------

/** How many recovery days the trend holds at most. The store keeps 90. */
export const RECOVERY_TREND_DAYS = 90;

/**
 * One day of watch data. Every value is optional: a watch that is not worn at night gives no HRV and no sleep.
 * A baseline is the median of the 28 days before the day, and is set only with 7 or more values.
 */
export type RecoveryPoint = {
  date: string;
  /** Last night's average HRV, ms. */
  hrv?: number;
  /** Garmin's own balanced range for the day, ms. */
  hrvLow?: number;
  hrvHigh?: number;
  /** Median HRV of the 28 days before, ms. */
  hrvBase?: number;
  /** Resting heart rate, bpm. */
  restingHr?: number;
  /** Median resting heart rate of the 28 days before, bpm. */
  restingBase?: number;
  /** Hours of sleep, 1 decimal. */
  sleepHours?: number;
  /** Hours of sleep the watch says the athlete needed, 1 decimal. */
  sleepNeedHours?: number;
  /** Garmin sleep score, 0-100. */
  sleepScore?: number;
  /** Body Battery: the high of the day, 0-100. */
  batteryHigh?: number;
};

export type OsRecoveryTrend = {
  /** False when no Garmin key is connected. `days` is then empty. */
  configured: boolean;
  /** Oldest first, at most RECOVERY_TREND_DAYS days, only days the store has. */
  days: RecoveryPoint[];
};

export type OsTrends = {
  today: string;
  year: OsYear;
  recovery: OsRecoveryTrend;
};

/** One part of the readiness score. */
export type ReadinessPart = {
  key: 'hrv' | 'restingHr' | 'sleep' | 'battery' | 'form';
  label: string;
  /** The reading in words, for example "52 ms, 4% above your normal". */
  text: string;
  /** 0 (bad) to 1 (good). */
  share: number;
  state: 'good' | 'ok' | 'low';
};

/** The readiness of one day. `score` is null when fewer than two parts have data. */
export type Readiness = {
  date: string;
  score: number | null;
  parts: ReadinessPart[];
};

// ---------------------------------------------------------------------------
// Single runs, from the Strava streams.
// ---------------------------------------------------------------------------

/** A run needs this many minutes of moving time for a heart rate drift number. */
export const DRIFT_MIN_MINUTES = 40;
/** The run-detail route looks at runs of this many days back. */
export const RUN_DETAIL_DAYS = 112;
/** Heart rate zones as shares of the threshold heart rate: the top of zones 1 to 4. Zone 5 is above the last. */
export const ZONE_TOPS = [0.81, 0.89, 0.93, 0.99] as const;

export type RunSplit = {
  /** 1 for the first mile. The last split can be a part of a mile. */
  mile: number;
  /** Miles of this split: 1, or less for the last one. */
  mi: number;
  /** Pace of the split, seconds per mile, moving time only. */
  pace: number;
  /** Average heart rate of the split. */
  hr?: number;
  /** Elevation change of the split, feet, signed. */
  elevFt?: number;
};

export type OsRunDetail = {
  /** The id of the log entry, 'strava:<id>'. */
  id: string;
  date: string;
  title: string;
  mi: number;
  /** Moving time in seconds. */
  sec: number;
  /**
   * Heart rate drift in percent: how much the speed per heartbeat dropped from the first half of the run
   * to the second half. 0 is no drift, 5 is 5% less speed for the same heart rate. Negative is possible.
   * Not set when the run is shorter than DRIFT_MIN_MINUTES or has no heart rate.
   */
  drift?: number;
  /** Seconds in heart rate zones 1 to 5. Not set with no heart rate or no threshold heart rate. */
  zones?: [number, number, number, number, number];
  /** Not set when the run has no distance stream. */
  splits?: RunSplit[];
  /** True when Strava had no stream for this run (a manual entry, for example). Then only the fields above `drift` are set. */
  empty?: boolean;
};

export type OsRunDetails = {
  /** Newest first: the long runs of the last RUN_DETAIL_DAYS days, and the newest run of any length. */
  runs: OsRunDetail[];
  /** Runs that are not read yet. The page calls the route again while this is above 0 and `stopped` is not set. */
  pending: number;
  /** Set when the route stops before all runs are read: no Strava connection, a refused call, or the hourly limit. */
  stopped?: 'no-strava' | 'denied' | 'limit' | 'error';
  /** The threshold heart rate the zones use. */
  thresholdHr?: number;
  /** True when another call is reading the runs now. The page waits and asks again, and this answer does not count as a read. */
  busy?: boolean;
};
