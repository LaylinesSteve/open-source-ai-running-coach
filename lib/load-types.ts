/**
 * Shared contract for the training-load model of the Fitness OS. Types and constants only.
 *
 * The model is the standard impulse-response one: each session gets a load number, and two
 * exponentially weighted averages of the daily load give fitness (42 days) and fatigue (7 days).
 * Form is fitness minus fatigue. All numbers are estimates: they compare the athlete with their
 * own past, they are not a medical measure.
 */
import type { EntryKind } from '@/lib/os-types';

export const LOAD = {
  /** Time constants, days. */
  fitnessDays: 42,
  fatigueDays: 7,
  /** Days of history that the model reads. The first fitnessDays of them are warm-up. */
  historyDays: 180,
  /** Days of the series that the page gets. */
  showDays: 84,
  /** Weeks of weekly load that the page gets. */
  showWeeks: 12,
  /** Fewer days of history than this: the verdict is 'warmup'. */
  minHistoryDays: 42,
  /** One session never counts for more than this (a watch left running, a multi-day sail). */
  maxSessionLoad: 600,
  /** A session longer than this is cut to this for the load, seconds, unless it is a run, a walk or a hike. */
  maxNonRunSec: 4 * 60 * 60,
  /** An in-app strength session with a time range shorter than strengthMinSec, or with none, counts as strengthDefaultSec, seconds. */
  strengthMinSec: 5 * 60,
  strengthDefaultSec: 45 * 60,
  /** Heart rates outside this range are not used. */
  minHr: 60,
  maxHr: 220,
  /** With no lactate threshold value: threshold = this share of the maximum heart rate. */
  thresholdShareOfMax: 0.9,
} as const;

/**
 * Load for one hour when the session has no heart rate and no relative effort.
 * 100 is one hour at threshold. A gym class also depends on its leg-load tag.
 */
export const LOAD_RATE_PER_HOUR: Record<EntryKind, number> = {
  run: 60,
  gym: 70,
  strength: 45,
  yoga: 20,
  ride: 50,
  walk: 25,
  other: 35,
};
/** Gym class rate by leg load: a class with a heavy lower-body lift costs more than a light one. */
export const GYM_RATE_BY_LEGS = { heavy: 80, moderate: 70, light: 60 } as const;

/**
 * hr: hours x (average HR / threshold HR) squared x 100.
 * effort: Strava relative effort, scaled to the hr method by the athlete's own sessions that have both.
 * rate: a fixed number per hour for the kind of session.
 */
export type LoadMethod = 'hr' | 'effort' | 'rate';

export interface SessionLoad {
  /** TrainingEntry.id. */
  entryId: string;
  date: string;
  kind: EntryKind;
  title: string;
  /** Rounded to a whole number. */
  load: number;
  method: LoadMethod;
}

export interface LoadDay {
  /** YYYY-MM-DD. */
  date: string;
  /** Sum of the sessions of the day. 0 on a rest day. */
  load: number;
  /** Fitness: 42-day weighted average, one decimal. */
  fitness: number;
  /** Fatigue: 7-day weighted average, one decimal. */
  fatigue: number;
  /** Form: yesterday's fitness minus yesterday's fatigue, one decimal. Positive is fresh. */
  form: number;
}

export interface LoadWeek {
  /** Monday, YYYY-MM-DD. */
  weekStart: string;
  load: number;
  byKind: Partial<Record<EntryKind, number>>;
}

/**
 * warmup: not enough history. building: fitness is rising at a sound rate.
 * steady: fitness is level. overreaching: fatigue is far above fitness, or fitness rises too fast.
 * fresh: fitness is level or falling and form is positive (a taper or an easy block).
 * detraining: fitness has fallen for four weeks.
 */
export type LoadVerdict = 'warmup' | 'building' | 'steady' | 'overreaching' | 'fresh' | 'detraining';

/** Where the threshold heart rate comes from. */
export type ThresholdSource = 'env' | 'garmin' | 'none';

export interface LoadSnapshot {
  /** The day the numbers are for (the owner's today). */
  asOf: string;
  fitness: number;
  fatigue: number;
  form: number;
  /** Fitness today minus fitness 28 days ago. */
  fitnessChange28: number;
  /** This week's load so far and the average of the 4 full weeks before it. */
  weekLoad: number;
  weekLoadAvg4: number;
  verdict: LoadVerdict;
  /** One plain sentence for the page, for example "Fitness is rising and fatigue is under control." */
  summary: string;
  /** Days of history behind the numbers. */
  historyDays: number;
  /** The last LOAD.showDays days, oldest first. */
  days: LoadDay[];
  /** The last LOAD.showWeeks weeks, oldest first. The last item is the current week. */
  weeks: LoadWeek[];
  /** Sessions of the last 42 days by method: shows how much of the model rests on heart rate. */
  methods: Record<LoadMethod, number>;
  thresholdHr?: number;
  thresholdSource: ThresholdSource;
  /** The sessions of asOf. */
  today: SessionLoad[];
}

/** Redis key for the cached Garmin heart-rate zones (owner singleton). Value: StoredThreshold. */
export const LOAD_KEYS = { threshold: 'os:load:threshold' } as const;

export interface StoredThreshold {
  thresholdHr?: number;
  maxHr?: number;
  fetchedAt: string;
}
