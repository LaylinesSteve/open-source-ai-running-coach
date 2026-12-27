/**
 * Which class days of a week are gym days. The gym has a class on most days, so "a class is on" says nothing.
 * This rule reads the run plan of the week and picks the days where a class fits. It has no AI and no store read:
 * the page and the server give it the same input and get the same answer.
 *
 * The owner's own choice always wins: "I'm going" and "Not going" are not changed here. A pick is only a suggestion
 * for a class that the owner has no choice for yet.
 */
import { classPlan, legLoadOf } from '@/lib/gym';
import type { LoadSnapshot } from '@/lib/load-types';
import type { GymClass, GymIntents, GymLevel, GymPicks, LegLoad, OsPlannedDay, OsWeekDay } from '@/lib/os-types';
import type { RecoverySnapshot } from '@/lib/recovery-types';

/** One week for the rule: Monday to Sunday, with the phase of the plan week. */
export interface PickWeek {
  days: OsWeekDay[];
  phase?: string;
  raceWeek?: boolean;
}

export interface PickOptions {
  today: string;
  intents?: GymIntents;
  level: GymLevel;
  /** YYYY-MM-DD. The day of the race and the day before it are never gym days. */
  raceDate?: string;
  /** The week before the first week, for the rules that look at the day before a Monday. No pick is made for it. */
  before?: OsWeekDay[];
  /** Set when the body asks for an easier day today (lowDayReason). Today is then not a gym day. */
  lowToday?: string;
  /**
   * The weekdays that the athlete goes to the gym, 0 Monday to 6 Sunday (from the setup). With no class schedule,
   * these days are the days that the rule picks from.
   */
  gymDays?: number[];
}

/**
 * A reason to keep today easy, from the watch and the training load, or undefined.
 * The same test as the notes use: a red or amber reading that is from today, an overreaching load, or a very low form.
 */
export function lowDayReason(recovery: RecoverySnapshot | null | undefined, training: LoadSnapshot | null | undefined): string | undefined {
  const a = recovery?.assessment;
  if (a && !a.stale && (a.level === 'red' || a.level === 'amber')) return 'Your recovery reading is low today';
  if (training && training.verdict !== 'warmup' && Number.isFinite(training.form) && (training.verdict === 'overreaching' || training.form < -25)) {
    return 'Your training load is high';
  }
  return undefined;
}

/** A run that needs fresh legs. */
const HARD_RUN = /tempo|interval|speed|threshold|\bhills?\b|repeat|race pace|fartlek|track|vo2|progression|time trial|tune-?up|\brace\b(?!\s*[- ]?(pace|day|week))|\d\s?x\s?\d/i;
/** Strides are part of an easy run: their text ("4x20s strides") is removed before the hard-run test. */
const STRIDES = /[^,;+.]*strides?[^,;+.]*/gi;

/**
 * The gym days that a week aims for, by the phase of the plan: more in the base weeks, fewer near the race.
 * A week with no phase (no plan, or a phase with another name) aims for 2.
 */
export function gymTarget(phase: string | undefined, raceWeek: boolean | undefined): number {
  if (raceWeek) return 0;
  const p = (phase ?? '').toLowerCase();
  if (/taper/.test(p)) return 1;
  if (/\brace\s*week\b/.test(p)) return 0;
  if (/base/.test(p)) return 3;
  return 2;
}

interface RunOfDay {
  /** 0: no run. -1: a run of unknown length ("45 min easy"). */
  miles: number;
  long: boolean;
  hard: boolean;
}

const NO_RUN: RunOfDay = { miles: 0, long: false, hard: false };

function runOf(p: OsPlannedDay | null | undefined): RunOfDay {
  if (!p) return NO_RUN;
  const dist = (p.dist ?? '').trim();
  let miles = 0;
  const inMiles = /^~?\s*(\d+(?:\.\d+)?)\s*(?:mi\b|miles?\b|$)/i.exec(dist);
  const inKm = /^~?\s*(\d+(?:\.\d+)?)\s*k(?:m)?\b/i.exec(dist);
  if (inMiles) miles = Number(inMiles[1]);
  else if (inKm) miles = Number(inKm[1]) * 0.621;
  // Text with no miles ("45 min easy", "Easy run") is a run of unknown length. "Rest", "Off" and no text are no run.
  else if (dist !== '' && !/^(rest|off)\b/i.test(dist)) miles = -1;
  const text = `${dist} ${p.notes ?? ''}`.replace(STRIDES, ' ');
  // A row with no run (a strength row, a rest row) is never a hard run.
  return { miles, long: !!p.long, hard: miles !== 0 && !p.long && HARD_RUN.test(text) };
}

function shift(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function gymDone(day: OsWeekDay): boolean {
  return !!day.gym?.attended || day.entries.some((e) => e.kind === 'gym');
}

/** The load on the legs. A class with data that the keyword rule cannot read counts as unknown, not as an error. */
function legsOf(c: GymClass, level: GymLevel): LegLoad | null {
  try {
    return legLoadOf(c, level);
  } catch {
    return null;
  }
}

function oneDecimal(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** The index of the long run of a week: the row with the mark, else the longest run when it is 10 mi or more. -1: none. */
function longIndex(runs: RunOfDay[]): number {
  const marked = runs.findIndex((r) => r.long);
  if (marked >= 0) return marked;
  const max = Math.max(0, ...runs.map((r) => r.miles));
  return max >= 10 ? runs.findIndex((r) => r.miles === max) : -1;
}

/** What a week needs to know about the days next to it. */
interface Edges {
  /** The Sunday before this week was the long run. */
  longBefore: boolean;
  /** The Sunday before this week is a gym day (done, planned or picked). */
  gymBefore: boolean;
  /** The run of the Monday after this week. */
  runAfter?: RunOfDay;
  /** The Monday after this week is the long run. */
  longAfter: boolean;
}

/** The picks of one week. Only a class of today or a later day with no choice can be a pick. Returns true when its Sunday is a gym day. */
function picksOfWeek(week: PickWeek, o: PickOptions, edges: Edges, out: GymPicks): boolean {
  const days = week.days;
  const last = days.length - 1;
  const runs = days.map((d) => runOf(d.planned));
  /** One of the athlete's own gym days (the list holds 0 Monday to 6 Sunday, as the days of a week). */
  const ownDay = (i: number) => !!o.gymDays?.includes(i);
  const longIdx = longIndex(runs);
  const longMiles = longIdx >= 0 ? runs[longIdx].miles : 0;
  const easyMax = Math.max(5, longMiles * 0.4);

  const target = gymTarget(week.phase, week.raceWeek);
  // Gym days that are fixed already: a class in the log, and a class the owner said yes to.
  const taken = new Set<number>();
  days.forEach((d, i) => {
    if (gymDone(d)) taken.add(i);
    // One of the athlete's own gym days, with no class: a strength session in the log is the gym day (a user has no
    // class connection, so most gym days arrive as a weight session), and a "yes" counts for a past day too.
    else if (!d.gym && ownDay(i) && (d.entries.some((e) => e.kind === 'strength') || o.intents?.[d.date] === 'yes')) taken.add(i);
    else if (d.gym && d.date >= o.today && classPlan(d.gym, o.intents?.[d.date]) === 'planned') taken.add(i);
  });
  const takenHere = taken.size;
  if (edges.gymBefore) taken.add(-1);
  // A week with no run plan gives the rule nothing to fit the gym to: its classes stay "optional".
  // With the athlete's own gym days, the rule still picks from them and spaces them.
  const noPlan = !days.some((d) => d.planned);
  if (noPlan && !o.gymDays?.length) return taken.has(last);
  let open = target - takenHere;

  interface Candidate {
    i: number;
    score: number;
    why: string;
    legs: LegLoad | null;
    /** Set when the day cannot be a gym day. */
    no?: string;
  }
  const candidates: Candidate[] = [];
  days.forEach((d, i) => {
    // A day with a class on the schedule, or one of the athlete's own gym days.
    if (!(d.gym || ownDay(i)) || d.date < o.today || taken.has(i)) return;
    if (classPlan(d.gym, o.intents?.[d.date]) !== 'available') return;
    const run = runs[i];
    const next = i < last ? runs[i + 1] : edges.runAfter;
    const longNext = i < last ? i + 1 === longIdx : edges.longAfter;
    const afterLong = i > 0 ? longIdx >= 0 && i === longIdx + 1 : edges.longBefore;
    const legs = d.gym ? legsOf(d.gym, o.level) : null;
    const c: Candidate = { i, score: 0, why: '', legs };

    if (o.raceDate && d.date === o.raceDate) c.no = 'Race day';
    else if (o.raceDate && d.date === shift(o.raceDate, -1)) c.no = 'Race tomorrow';
    else if (o.lowToday && d.date === o.today) c.no = o.lowToday;
    // A row of the training plan that names the gym is the plan's own gym day: only the rules above come before it.
    else if (d.planGym) c.no = undefined;
    else if (i === longIdx) c.no = 'Long run day';
    else if (longNext) c.no = 'Long run tomorrow';
    else if (run.hard && legs === 'heavy') c.no = 'Hard run today, and the class is heavy on the legs';
    else if (next?.hard && legs === 'heavy') c.no = 'Hard run tomorrow, and the class is heavy on the legs';

    if (run.miles === 0) {
      c.score = 3;
      c.why = 'Rest day on your run plan';
    } else if (run.hard) {
      c.score = 0.5;
      c.why = d.gym ? 'Hard run today, so keep the class easy' : 'Hard run today, so keep the gym session easy';
    } else if (run.miles > 0 && run.miles <= easyMax) {
      c.score = 2;
      c.why = `Short run day (${oneDecimal(run.miles)} mi)`;
    } else {
      c.score = 1;
      c.why = run.miles > 0 ? `Medium run day (${oneDecimal(run.miles)} mi)` : 'Run day';
    }
    if (legs === 'heavy') c.score -= 1;
    if (legs === 'light') {
      c.score += 0.5;
      c.why += ', and the class is light on the legs';
    }
    // The day after the long run is for recovery.
    if (afterLong) c.score -= 1;
    if (next?.hard) c.score -= 0.5;
    if (d.planGym) {
      c.score += 5;
      c.why = 'Your plan names the gym today';
    }
    if (noPlan) c.why = 'One of your gym days';
    candidates.push(c);
  });

  const picked = new Set<number>();
  while (open > 0) {
    let best: Candidate | null = null;
    let bestScore = 0;
    for (const c of candidates) {
      if (c.no || picked.has(c.i)) continue;
      // Two gym days in a row are the last choice. Three in a row are not a choice.
      const near = [c.i - 1, c.i + 1].filter((n) => taken.has(n) || picked.has(n)).length;
      if (near === 2) continue;
      const score = c.score - near * 1.5;
      if (score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
    if (!best) break;
    picked.add(best.i);
    open -= 1;
  }

  const full = target - takenHere <= 0;
  for (const c of candidates) {
    const date = days[c.i].date;
    if (picked.has(c.i)) out[date] = { pick: true, reason: c.why };
    else if (c.no) out[date] = { pick: false, reason: c.no };
    else if (target === 0) out[date] = { pick: false, reason: week.raceWeek ? 'Race week: no gym' : 'No gym days this week' };
    else if (full) out[date] = { pick: false, reason: `You have your ${target === 1 ? 'gym day' : `${target} gym days`} this week` };
    else if (picked.size === 0) out[date] = { pick: false, reason: c.legs === 'heavy' ? 'The class is heavy on the legs for a run day' : days[c.i].gym ? 'This class does not fit your runs' : 'This day does not fit your runs' };
    else out[date] = { pick: false, reason: 'Other days fit your runs better' };
  }
  return taken.has(last) || picked.has(last);
}

/**
 * The gym days of the given weeks, by date. A date is in the answer only when it has a class that the owner has no
 * choice for: today or a later day, not done, not "I'm going", not "Not going".
 */
export function gymPicks(weeks: PickWeek[], o: PickOptions): GymPicks {
  const out: GymPicks = {};
  const list = weeks.filter((w) => Array.isArray(w?.days) && w.days.length > 0).sort((a, b) => a.days[0].date.localeCompare(b.days[0].date));
  let prevDays = o.before;
  // null: the week before is the context week, so its Sunday is read from its own data.
  let prevSundayGym: boolean | null = null;
  list.forEach((week, n) => {
    const monday = week.days[0].date;
    const sunday = prevDays?.[prevDays.length - 1];
    const before = prevDays && sunday && shift(sunday.date, 1) === monday ? { runs: prevDays.map((d) => runOf(d.planned)), day: sunday } : null;
    const after = list[n + 1]?.days;
    const afterRuns = after && shift(week.days[week.days.length - 1].date, 1) === after[0].date ? after.map((d) => runOf(d.planned)) : null;
    const edges: Edges = {
      longBefore: !!before && longIndex(before.runs) === before.runs.length - 1,
      gymBefore:
        !!before && (prevSundayGym ?? (gymDone(before.day) || (!!before.day.gym && classPlan(before.day.gym, o.intents?.[before.day.date]) === 'planned'))),
      runAfter: afterRuns?.[0],
      longAfter: !!afterRuns && longIndex(afterRuns) === 0,
    };
    prevSundayGym = picksOfWeek(week, o, edges, out);
    prevDays = week.days;
  });
  return out;
}
