import { ultraLength } from '@/lib/plan-distance';
import { MAX_PLAN_WEEKS, MIN_PLAN_WEEKS, RACE_DISTANCE_OPTIONS } from '@/lib/race-distances';

/**
 * The fields of the new-plan form, as the form keeps them (text, so that a
 * blank field stays blank). The setup chat fills these in; the runner checks
 * them and submits the form as usual. Safe to import in the browser.
 */
export interface PlanSetupFields {
  firstName: string;
  lastName: string;
  age: string;
  gender: string;
  raceName: string;
  raceDate: string;
  planWeeks: string;
  distance: string;
  /** The exact length of an ultra in miles. Blank: the usual length of the distance. */
  raceMiles: string;
  raceUrl: string;
  goal: string;
  targetTime: string;
  trainingDaysPerWeek: string;
  preferredDays: string[];
  longRunDay: string;
  currentWeeklyMiles: string;
  preferredTimeOfDay: string;
  trailVsRoad: string;
  runThisDistanceBefore: '' | 'yes' | 'no';
  crossTraining: '' | 'yes' | 'no';
  crossTrainingType: string;
  injuriesOrLimitations: string;
  additionalInfo: string;
}

export type PlanSetupKey = keyof PlanSetupFields;

export const GENDERS = ['Female', 'Male', 'Non-binary', 'Other'] as const;
export const GOALS = [
  'Finish strong / have fun',
  'First ultra',
  'First marathon',
  'PR / time goal',
  'Qualify for longer race',
  'Stay consistent',
  'Other',
] as const;
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const TRAINING_DAYS = [2, 3, 4, 5, 6, 7] as const;
export const TIMES_OF_DAY = ['Morning', 'Afternoon', 'Evening', 'Flexible'] as const;
export const SURFACES = ['Trail', 'Road', 'Both', 'No preference'] as const;
export const DISTANCES = RACE_DISTANCE_OPTIONS.map((o) => o.value);

/** Form labels, for the "Filled in" line under a chat reply. */
export const FIELD_LABELS: Record<PlanSetupKey, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  age: 'Age',
  gender: 'Gender',
  raceName: 'Race name',
  raceDate: 'Race date',
  planWeeks: 'Plan length',
  distance: 'Race distance',
  raceMiles: 'Exact race length',
  raceUrl: 'Race link',
  goal: 'Goal',
  targetTime: 'Target time',
  trainingDaysPerWeek: 'Days per week',
  preferredDays: 'Best days',
  longRunDay: 'Long run day',
  currentWeeklyMiles: 'Weekly mileage',
  preferredTimeOfDay: 'Time of day',
  trailVsRoad: 'Trail or road',
  runThisDistanceBefore: 'Run this distance before',
  crossTraining: 'Cross training',
  crossTrainingType: 'Cross training type',
  injuriesOrLimitations: 'Injuries or limitations',
  additionalInfo: 'Anything else',
};

/** Fields inside the form's "Advanced" section. */
export const ADVANCED_FIELDS: PlanSetupKey[] = [
  'trainingDaysPerWeek',
  'preferredDays',
  'longRunDay',
  'currentWeeklyMiles',
  'preferredTimeOfDay',
  'trailVsRoad',
  'runThisDistanceBefore',
  'crossTraining',
  'crossTrainingType',
];

export const EMPTY_PLAN_SETUP: PlanSetupFields = {
  firstName: '',
  lastName: '',
  age: '',
  gender: '',
  raceName: '',
  raceDate: '',
  planWeeks: '',
  distance: '50K',
  raceUrl: '',
  raceMiles: '',
  goal: '',
  targetTime: '',
  trainingDaysPerWeek: '',
  preferredDays: [],
  longRunDay: '',
  currentWeeklyMiles: '',
  preferredTimeOfDay: '',
  trailVsRoad: '',
  runThisDistanceBefore: '',
  crossTraining: '',
  crossTrainingType: '',
  injuriesOrLimitations: '',
  additionalInfo: '',
};

/**
 * The longest text of each field. One list for the setup chat, the form of a signed-in user and "Tune your plan":
 * a value that one of them stores must fit in the others, or an edit of another field cuts it.
 */
export const PLAN_TEXT_LIMITS = {
  firstName: 60,
  lastName: 60,
  raceName: 120,
  raceUrl: 300,
  targetTime: 60,
  currentWeeklyMiles: 40,
  crossTrainingType: 80,
  injuriesOrLimitations: 400,
  additionalInfo: 1000,
} as const satisfies Partial<Record<PlanSetupKey, number>>;

export const RACE_LINK_ERROR = 'The race link must start with https:// or http://';

/** True for an empty race link, or a web address. The plan page shows the same two protocols as a link. */
export function raceLinkOk(value: string): boolean {
  if (!value) return true;
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T | '' {
  const v = text(value, 60).toLowerCase();
  return options.find((o) => o.toLowerCase() === v) ?? '';
}

function wholeNumber(value: unknown, min: number, max: number): string {
  const n = typeof value === 'number' ? value : parseInt(text(value, 10), 10);
  return Number.isFinite(n) && n >= min && n <= max ? String(Math.round(n)) : '';
}

function yesNo(value: unknown): '' | 'yes' | 'no' {
  if (value === true) return 'yes';
  if (value === false) return 'no';
  return oneOf(value, ['yes', 'no'] as const);
}

/** A YYYY-MM-DD date that exists and is not before `today` (also YYYY-MM-DD). */
export function futureDate(value: unknown, today: string): string {
  const v = text(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  const d = new Date(`${v}T12:00:00Z`);
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(today) && v < today ? '' : v;
}

/**
 * Keep only the fields that hold a value the form accepts. Nothing from the
 * model or the page is trusted. A field that is missing or not valid is left
 * out, so the form keeps what it has.
 */
export function sanitizePlanSetup(raw: unknown, today: string): Partial<PlanSetupFields> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Partial<PlanSetupFields> = {};
  const set = <K extends PlanSetupKey>(key: K, value: PlanSetupFields[K]) => {
    if (Array.isArray(value) ? value.length : value) out[key] = value;
  };

  for (const [key, max] of Object.entries(PLAN_TEXT_LIMITS) as [PlanSetupKey, number][]) {
    if (key !== 'raceUrl') set(key, text(r[key], max));
  }
  set('age', wholeNumber(r.age, 10, 100));
  set('gender', oneOf(r.gender, GENDERS));
  set('raceDate', futureDate(r.raceDate, today));
  set('planWeeks', wholeNumber(r.planWeeks, MIN_PLAN_WEEKS, MAX_PLAN_WEEKS));
  set('distance', oneOf(r.distance, DISTANCES));
  set('raceMiles', String(ultraLength(r.raceMiles) ?? ''));
  const url = text(r.raceUrl, PLAN_TEXT_LIMITS.raceUrl);
  set('raceUrl', /^https?:\/\/[^\s]+$/i.test(url) ? url : '');
  set('goal', oneOf(r.goal, GOALS));
  set('trainingDaysPerWeek', wholeNumber(r.trainingDaysPerWeek, 2, 7));
  if (Array.isArray(r.preferredDays)) {
    const days = r.preferredDays.map((d) => oneOf(d, DAYS)).filter(Boolean) as string[];
    set('preferredDays', DAYS.filter((d) => days.includes(d)));
  }
  set('longRunDay', oneOf(r.longRunDay, DAYS));
  set('preferredTimeOfDay', oneOf(r.preferredTimeOfDay, TIMES_OF_DAY));
  set('trailVsRoad', oneOf(r.trailVsRoad, SURFACES));
  set('runThisDistanceBefore', yesNo(r.runThisDistanceBefore));
  set('crossTraining', yesNo(r.crossTraining));
  return out;
}

/** Read the whole form as the page sends it, with blanks kept as blanks. */
export function readPlanSetup(raw: unknown, today: string): PlanSetupFields {
  return { ...EMPTY_PLAN_SETUP, distance: '', ...sanitizePlanSetup(raw, today) };
}
