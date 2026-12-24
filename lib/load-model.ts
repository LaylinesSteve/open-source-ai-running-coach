/**
 * Training-load model of the Fitness OS. Pure and client-safe: no store, no env, no network.
 *
 * The method is the standard impulse-response one. Each session gets a load number, and two
 * exponentially weighted averages of the daily load give fitness and fatigue. All numbers are
 * estimates that compare the athlete with their own past. They are not a measurement.
 */

import { legLoadOf } from '@/lib/gym';
import {
  GYM_RATE_BY_LEGS,
  LOAD,
  LOAD_RATE_PER_HOUR,
  type LoadDay,
  type LoadMethod,
  type LoadSnapshot,
  type LoadVerdict,
  type LoadWeek,
  type SessionLoad,
  type ThresholdSource,
} from '@/lib/load-types';
import type { GymLevel, TrainingEntry } from '@/lib/os-types';
import { addDaysYmd, mondayOf } from '@/lib/training-log';

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Sessions with heart rate and relative effort that the effort scale needs. */
const MIN_SCALE_SESSIONS = 5;
/** Days of the seed: fitness and fatigue start at the mean daily load of these days. */
const SEED_DAYS = 14;
/** The fitness change is read over this number of days. */
const CHANGE_DAYS = 28;
/** Full weeks in the weekly average. */
const AVG_WEEKS = 4;

/**
 * Limits of the verdict. These numbers are heuristics from common coaching practice, not physiology
 * and not a medical measure. The text for the athlete calls them a model reading, never a fact.
 */
const VERDICT = {
  /** Form below this: overreaching. */
  formDeep: -30,
  /** Form below this with a fast rise of fitness: overreaching. */
  formLow: -20,
  /** A rise of fitness in 28 days above this is fast. */
  riseFast: 8,
  /** A rise of fitness in 28 days from this value: building. */
  riseBuild: 2,
  /** A fall of fitness in 28 days to this value or lower: detraining, unless the fall is recent and form is fresh. */
  fallDetrain: -6,
  /**
   * Detraining with a fresh form needs this share of the 28-day fall in the older 14 days.
   * A fall that sits in the last two weeks is a taper or an easy block, not four weeks of lost fitness.
   */
  olderShare: 1 / 3,
  /** A fall to this value or lower with form above formFresh: fresh. */
  fallFresh: -2,
  formFresh: 5,
} as const;

function r1(value: number): number {
  return Math.round(value * 10) / 10;
}

function positive(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Hours that count for the load. A long session that is not a run or a walk is cut (a watch left on, a sail). */
function loadHours(e: TrainingEntry): number {
  const sec = positive(e.durationSec);
  const cut = e.kind === 'run' || e.kind === 'walk' ? sec : Math.min(sec, LOAD.maxNonRunSec);
  return cut / 3600;
}

/** hours x (average HR / threshold HR) squared x 100. 0 when the entry has no usable heart rate. */
function hrLoad(e: TrainingEntry, thresholdHr: number): number {
  const hr = positive(e.avgHr);
  if (!thresholdHr || hr < LOAD.minHr || hr > LOAD.maxHr) return 0;
  const ratio = hr / thresholdHr;
  return loadHours(e) * ratio * ratio * 100;
}

/**
 * Hours for the fixed rate. An in-app strength session often has no usable time range: one set was
 * skipped, or all sets were ticked at the end. The log keeps only sessions with work in them, so such
 * a session counts with a default length and does not drop out of the model.
 */
function rateHours(e: TrainingEntry): number {
  const hours = loadHours(e);
  if (e.kind === 'strength' && e.strength && hours * 3600 < LOAD.strengthMinSec) return LOAD.strengthDefaultSec / 3600;
  return hours;
}

function rateLoad(e: TrainingEntry, gymLevel: GymLevel): number {
  const rate =
    e.kind === 'gym'
      ? GYM_RATE_BY_LEGS[(e.gym ? legLoadOf(e.gym, gymLevel) : null) ?? 'moderate']
      : LOAD_RATE_PER_HOUR[e.kind] ?? LOAD_RATE_PER_HOUR.other;
  return rateHours(e) * rate;
}

/** One row for each entry id with a valid date. A range of the log that was read twice gives one session. */
function uniqueEntries(entries: TrainingEntry[]): TrainingEntry[] {
  const seen = new Set<string>();
  const out: TrainingEntry[] = [];
  for (const e of entries ?? []) {
    if (!e || typeof e.id !== 'string' || !YMD_RE.test(String(e.date)) || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
  }
  return out;
}

/**
 * The load of each session. Order of the methods: heart rate, relative effort, a fixed rate per hour.
 * A session with no duration and no usable data has no load and is left out.
 * The one exception is an in-app strength session: see rateHours.
 */
export function sessionLoads(
  entries: TrainingEntry[],
  opts: { thresholdHr?: number; gymLevel: GymLevel }
): SessionLoad[] {
  const list = uniqueEntries(entries);
  const thresholdHr = positive(opts.thresholdHr);

  // The personal scale of Strava relative effort: the median of (hr load / effort) on the athlete's own sessions.
  const ratios: number[] = [];
  for (const e of list) {
    const effort = positive(e.sufferScore);
    const hr = hrLoad(e, thresholdHr);
    if (effort > 0 && hr > 0) ratios.push(hr / effort);
  }
  const effortScale = ratios.length >= MIN_SCALE_SESSIONS ? median(ratios) : 0;

  const out: SessionLoad[] = [];
  for (const e of list) {
    let method: LoadMethod = 'hr';
    let raw = hrLoad(e, thresholdHr);
    if (raw <= 0 && effortScale > 0) {
      method = 'effort';
      raw = positive(e.sufferScore) * effortScale;
    }
    if (raw <= 0) {
      method = 'rate';
      raw = rateLoad(e, opts.gymLevel);
    }
    const load = Math.round(Math.min(raw, LOAD.maxSessionLoad));
    if (!(load > 0)) continue;
    out.push({ entryId: e.id, date: e.date, kind: e.kind, title: e.title, load, method });
  }
  return out;
}

/**
 * One row for each calendar day from 'from' to 'to'. A rest day has load 0.
 * Fitness and fatigue start at the mean daily load of the first 14 days, so the series has no cold start at zero.
 */
export function dailySeries(sessions: SessionLoad[], from: string, to: string): LoadDay[] {
  if (!YMD_RE.test(from) || !YMD_RE.test(to) || from > to) return [];
  const byDay = new Map<string, number>();
  for (const s of sessions ?? []) {
    if (s.date < from || s.date > to) continue;
    byDay.set(s.date, (byDay.get(s.date) ?? 0) + s.load);
  }
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDaysYmd(d, 1)) dates.push(d);

  const seedDates = dates.slice(0, SEED_DAYS);
  const seed = seedDates.reduce((sum, d) => sum + (byDay.get(d) ?? 0), 0) / seedDates.length;
  const kFitness = 1 - Math.exp(-1 / LOAD.fitnessDays);
  const kFatigue = 1 - Math.exp(-1 / LOAD.fatigueDays);

  let fitness = seed;
  let fatigue = seed;
  const out: LoadDay[] = [];
  for (const date of dates) {
    const load = byDay.get(date) ?? 0;
    // Form reads the values at the end of the day before, so today's session does not change today's form.
    const form = fitness - fatigue;
    fitness += (load - fitness) * kFitness;
    fatigue += (load - fatigue) * kFatigue;
    out.push({ date, load, fitness: r1(fitness), fatigue: r1(fatigue), form: r1(form) });
  }
  return out;
}

/** Load of each Monday to Sunday week, oldest first. The last item is the week of 'today'. */
export function weeklyLoad(sessions: SessionLoad[], today: string, weeks: number): LoadWeek[] {
  const last = mondayOf(today);
  const out: LoadWeek[] = [];
  const index = new Map<string, LoadWeek>();
  for (let i = Math.max(1, Math.floor(weeks)) - 1; i >= 0; i--) {
    const week: LoadWeek = { weekStart: addDaysYmd(last, -7 * i), load: 0, byKind: {} };
    out.push(week);
    index.set(week.weekStart, week);
  }
  for (const s of sessions ?? []) {
    if (s.date > today) continue;
    const week = index.get(mondayOf(s.date));
    if (!week) continue;
    week.load += s.load;
    week.byKind[s.kind] = (week.byKind[s.kind] ?? 0) + s.load;
  }
  return out;
}

/** The verdict for the last day of the series. The limits are heuristics: see VERDICT. */
export function loadVerdict(days: LoadDay[]): { verdict: LoadVerdict; fitnessChange28: number } {
  const last = days[days.length - 1];
  if (!last) return { verdict: 'warmup', fitnessChange28: 0 };
  // A short series compares with its first day.
  const before = days[Math.max(0, days.length - 1 - CHANGE_DAYS)];
  const fitnessChange28 = r1(last.fitness - before.fitness);
  const form = last.form;
  // The part of the fall that is in the older half of the 28 days. A taper has almost none there.
  const mid = days[Math.max(0, days.length - 1 - CHANGE_DAYS / 2)];
  const recentFall = mid.fitness - before.fitness > fitnessChange28 * VERDICT.olderShare;
  const taper = recentFall && form > VERDICT.formFresh;

  let verdict: LoadVerdict = 'steady';
  if (days.length < LOAD.minHistoryDays) verdict = 'warmup';
  else if (form < VERDICT.formDeep || (form < VERDICT.formLow && fitnessChange28 > VERDICT.riseFast)) verdict = 'overreaching';
  else if (fitnessChange28 >= VERDICT.riseBuild) verdict = 'building';
  else if (fitnessChange28 <= VERDICT.fallDetrain && !taper) verdict = 'detraining';
  else if (fitnessChange28 <= VERDICT.fallFresh && form > VERDICT.formFresh) verdict = 'fresh';
  return { verdict, fitnessChange28 };
}

function signed(value: number): string {
  return (value > 0 ? '+' : '') + String(value);
}

type SummaryInput = Pick<LoadSnapshot, 'verdict' | 'fitness' | 'fatigue' | 'form' | 'fitnessChange28' | 'historyDays'>;

/** One plain sentence for the page. It reports what the model shows and makes no medical claim. */
export function loadSummary(s: SummaryInput): string {
  const change = Math.abs(s.fitnessChange28);
  switch (s.verdict) {
    case 'warmup':
      return `The load model has ${s.historyDays} ${s.historyDays === 1 ? 'day' : 'days'} of your training so far; it needs ${LOAD.minHistoryDays} before it can read a trend.`;
    case 'overreaching':
      return `The model shows fatigue (${s.fatigue}) well above fitness (${s.fitness}), with form at ${signed(s.form)}: a few lighter days would let it settle.`;
    case 'building':
      return `Fitness is up ${change} points in 4 weeks and form is ${signed(s.form)}: the build looks under control.`;
    case 'detraining':
      return `Fitness is down ${change} points in 4 weeks: your load has been lower than your usual.`;
    case 'fresh':
      return `Fitness has eased ${change} points in 4 weeks and form is ${signed(s.form)}: the model shows you fresh.`;
    default:
      return `Fitness is level (${signed(s.fitnessChange28)} in 4 weeks) and form is ${signed(s.form)}: a steady block.`;
  }
}

/** All that the page and the coach get from the model, for the owner's day 'today'. */
export function buildLoadSnapshot(
  entries: TrainingEntry[],
  today: string,
  opts: { thresholdHr?: number; thresholdSource: ThresholdSource; gymLevel: GymLevel }
): LoadSnapshot {
  const thresholdHr = positive(opts.thresholdHr) ? Math.round(positive(opts.thresholdHr)) : undefined;
  const windowStart = addDaysYmd(today, -(LOAD.historyDays - 1));
  // A future-dated entry (a wrong clock, a planned item) is not training yet.
  const past = (entries ?? []).filter((e) => e && YMD_RE.test(String(e.date)) && e.date <= today && e.date >= windowStart);
  const sessions = sessionLoads(past, { thresholdHr, gymLevel: opts.gymLevel });

  // The history starts at the first session, so days before the log existed are not counted as rest.
  const first = sessions.reduce((min, s) => (s.date < min ? s.date : min), today);
  const all = dailySeries(sessions, first, today);
  const last = all[all.length - 1];
  const { verdict, fitnessChange28 } = loadVerdict(all);

  const weeksAll = weeklyLoad(sessions, today, Math.max(LOAD.showWeeks, AVG_WEEKS + 1));
  const current = weeksAll[weeksAll.length - 1];
  const fullWeeks = weeksAll.slice(-(AVG_WEEKS + 1), -1);
  const weekLoadAvg4 = Math.round(fullWeeks.reduce((sum, w) => sum + w.load, 0) / AVG_WEEKS);

  const methods: Record<LoadMethod, number> = { hr: 0, effort: 0, rate: 0 };
  const methodsFrom = addDaysYmd(today, -(LOAD.fitnessDays - 1));
  for (const s of sessions) if (s.date >= methodsFrom) methods[s.method] += 1;

  const core = {
    verdict,
    fitness: last?.fitness ?? 0,
    fatigue: last?.fatigue ?? 0,
    form: last?.form ?? 0,
    fitnessChange28,
    historyDays: all.length,
  };
  return {
    asOf: today,
    ...core,
    weekLoad: current?.load ?? 0,
    weekLoadAvg4,
    summary: loadSummary(core),
    days: all.slice(-LOAD.showDays),
    weeks: weeksAll.slice(-LOAD.showWeeks),
    methods,
    ...(thresholdHr ? { thresholdHr } : {}),
    thresholdSource: thresholdHr ? opts.thresholdSource : 'none',
    today: sessions.filter((s) => s.date === today),
  };
}

const VERDICT_WORDS: Record<LoadVerdict, string> = {
  warmup: 'not enough history yet for a trend',
  building: 'building: fitness is rising at a sound rate',
  steady: 'steady: fitness is level',
  overreaching: 'overreaching: fatigue is far above fitness, or fitness is rising very fast',
  fresh: 'fresh: fitness is level or easing and form is positive (a taper or an easy block)',
  detraining: 'detraining: fitness has fallen for four weeks',
};

/** A compact block for an AI prompt. '' when the model has too little history to say anything. */
export function loadLines(snapshot: LoadSnapshot): string {
  if (!snapshot) return '';
  if (snapshot.verdict === 'warmup' && snapshot.historyDays < SEED_DAYS) return '';
  const m = snapshot.methods;
  const total = m.hr + m.effort + m.rate;
  const weekShare =
    snapshot.weekLoadAvg4 > 0 ? ` (${Math.round((snapshot.weekLoad / snapshot.weekLoadAvg4) * 100)}% of the average, week not finished)` : '';
  const lines = [
    "=== TRAINING LOAD (model estimate from the athlete's own log; a trend, not a measurement) ===",
    `Fitness (42-day load average): ${snapshot.fitness}`,
    `Fatigue (7-day load average): ${snapshot.fatigue}`,
    `Form (fitness minus fatigue, positive is fresh): ${signed(snapshot.form)}`,
    `Fitness change in 28 days: ${signed(snapshot.fitnessChange28)}`,
    `Load this week so far: ${snapshot.weekLoad}; average of the 4 full weeks before: ${snapshot.weekLoadAvg4}${weekShare}`,
    `Reading: ${VERDICT_WORDS[snapshot.verdict]} (a heuristic, based on ${snapshot.historyDays} days of history)`,
    total > 0
      ? `Data quality: ${m.hr} of the last 42 days' ${total} sessions used heart rate, ${m.effort} relative effort, ${m.rate} a fixed rate per hour`
      : "Data quality: no sessions in the last 42 days",
  ];
  if (!snapshot.thresholdHr) lines.push('No threshold heart rate is known, so no session load uses heart rate.');
  return lines.join('\n');
}
