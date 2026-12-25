/**
 * Shared contract for the Garmin recovery data of the Fitness OS. Types and constants only.
 * Source: Garmin Connect Personal API (HRV, sleep, Body Battery, resting heart rate, stress).
 * Training readiness and training status are not in that API.
 */

/** Redis keys. Owner singleton, like the other os: keys. */
export const RECOVERY_KEYS = {
  /** RecoveryStore. */
  days: 'os:recovery',
} as const;

export const RECOVERY_LIMITS = {
  /** Days kept in the store. */
  keepDays: 90,
  /** Days read from Garmin in the first sync. */
  firstWindowDays: 28,
  /** Days read again in each later sync (Garmin can fill a day in late). */
  refreshDays: 3,
  /** Days of history for the personal baselines. */
  baselineDays: 28,
  /** Key names kept for one answer in RecoveryAnswerInfo (body names and row names together). */
  diagnosticNames: 40,
  /** Characters kept for the drop reasons of one answer in RecoveryAnswerInfo. */
  diagnosticDropped: 160,
  /** The newest days (today included) that must all be without night data for the "daytime data only" state. */
  noNightDays: 3,
} as const;

export type HrvStatus = 'balanced' | 'unbalanced' | 'low' | 'poor' | 'none';

/** One calendar day (the local day the athlete woke up), as the watch reports it. Every field is optional. */
export interface RecoveryDay {
  /** YYYY-MM-DD. */
  date: string;
  hrv?: {
    /** Overnight average, ms. */
    lastNightAvg?: number;
    /** 7-day average, ms. */
    weeklyAvg?: number;
    status?: HrvStatus;
    /** Garmin's personal balanced range, ms. */
    balancedLow?: number;
    balancedHigh?: number;
  };
  sleep?: {
    /** Total sleep, seconds. */
    seconds?: number;
    /** Overall sleep score, 0 to 100. */
    score?: number;
    deepSec?: number;
    remSec?: number;
    awakeSec?: number;
    /** Garmin's sleep need for that night, seconds. */
    needSec?: number;
  };
  bodyBattery?: {
    atWake?: number;
    high?: number;
    low?: number;
    charged?: number;
    drained?: number;
  };
  /** Beats per minute. */
  restingHr?: number;
  restingHr7d?: number;
  /** Average stress, 0 to 100. */
  stressAvg?: number;
  /** ISO time of the fetch. */
  fetchedAt?: string;
  /** The athlete's calendar day (YYYY-MM-DD) of the fetch. A row read on a later day than its date has final values. */
  fetchedOn?: string;
}

/** The Garmin paths that one sync reads: HRV, sleep, the daily summaries of a date range, and the summary of one day. */
export type RecoverySourceKey = 'hrv' | 'sleep' | 'summaryRange' | 'summaryDay';
export const RECOVERY_SOURCE_KEYS: readonly RecoverySourceKey[] = ['hrv', 'sleep', 'summaryRange', 'summaryDay'];

/** What one Garmin path answered in the last sync. Key names and value types only, never values. */
export interface RecoveryAnswerInfo {
  /** HTTP status of the last request. 0: no answer (a network error or a timeout). */
  status: number;
  /** Rows that gave a value for a day in the range. */
  rows: number;
  /** Only for a 200 answer with zero rows: the key names of the body. "(array of N)" for a list. */
  keys?: string[];
  /** Only for a 200 answer with zero rows: the key names of the first row of the body. */
  rowKeys?: string[];
  /**
   * Only for a 200 answer with rows that gave no value: the count and the reasons, with the TYPE of the field
   * that failed and never its value. For example "3 dropped: no sleep time (sleepTimeSeconds: null)".
   */
  dropped?: string;
}

export interface RecoverySourceInfo extends RecoveryAnswerInfo {
  /** The one-day path of the source (HRV and sleep), when the sync used it as the fallback. */
  oneDay?: RecoveryAnswerInfo;
}

/** A source with no entry got no request in the last sync. */
export type RecoverySources = Partial<Record<RecoverySourceKey, RecoverySourceInfo>>;

export interface RecoveryStore {
  /** Newest first, one row per date, max RECOVERY_LIMITS.keepDays. */
  days: RecoveryDay[];
  lastSyncAt?: string;
  lastError?: string;
  /** What each Garmin source answered in the last sync. */
  sources?: RecoverySources;
}

/**
 * green: train as planned. amber: keep the session, lower the intensity or volume.
 * red: easy day or rest. unknown: not enough data (no watch data for today, or no baseline).
 */
export type RecoveryLevel = 'green' | 'amber' | 'red' | 'unknown';

export interface RecoverySignal {
  key: 'hrv' | 'sleep' | 'bodyBattery' | 'restingHr' | 'stress';
  /** Short value for a chip, for example "52 ms", "6 h 10 min", "38". */
  value: string;
  /** How it compares with the athlete's own baseline, for example "balanced", "-12% vs 28-day", "+6 bpm vs 7-day". */
  compare?: string;
  level: RecoveryLevel;
}

/** A rule-based reading of one day against the athlete's own baselines. No AI. */
export interface RecoveryAssessment {
  date: string;
  level: RecoveryLevel;
  signals: RecoverySignal[];
  /** One plain sentence for the page, for example "HRV is low and you slept 5 h 20 min: keep today easy." */
  summary: string;
  /** True when the day row is older than the requested day (the watch has not synced today). */
  stale?: boolean;
  /**
   * True when the watch sends daytime data (resting heart rate, stress, Body Battery) but no night data
   * (sleep, HRV, Body Battery at wake) for the newest days. The level is then 'unknown' and there are no signals.
   */
  noNightData?: boolean;
}

/**
 * The daytime values of the newest complete day (a day before today). Information only:
 * not a readiness level, and never a reason for advice by itself.
 */
export interface RecoveryDaytime {
  /** YYYY-MM-DD of the complete day. */
  date: string;
  /** Final resting heart rate of that day, bpm. */
  restingHr?: number;
  /** restingHr minus the median of the 28 days before, in whole bpm. Absent with too little history. */
  restingHrDiff?: number;
  /** For example "+1 vs your 28-day median". */
  restingHrCompare?: string;
  /** Average stress, 0 to 100. */
  stressAvg?: number;
  bodyBatteryHigh?: number;
  bodyBatteryLow?: number;
  /** Resting heart rate of the 7 days that end on 'date', oldest first. Days with no value are left out. */
  restingHrTrend: { date: string; value: number }[];
}

/** What the OS page and the coach get. */
export interface RecoverySnapshot {
  /** False when GARMIN_PERSONAL_API_KEY is not set. */
  configured: boolean;
  today?: RecoveryDay;
  assessment?: RecoveryAssessment;
  /** The last 7 days, oldest first, for a small trend. */
  recent: RecoveryDay[];
  /** The daytime values of the newest complete day, when the store has them. */
  daytime?: RecoveryDaytime;
  lastSyncAt?: string;
  lastError?: string;
  /** What each Garmin source answered in the last sync, for the Connections panel. */
  sources?: RecoverySources;
}
