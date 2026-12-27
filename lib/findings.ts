/**
 * The first things a new user sees: three findings about their training, worked out from the run log alone.
 * Pure: no AI, no store read. Each number comes from whole activities (distance, moving time and date), which is
 * all that the Strava list gives. A finding says what the number is, why it matters and one thing to change.
 *
 * The findings are for the athlete, so the texts are plain and never claim more than the data shows: a tempo block
 * inside an easy-average run is invisible here, and a race estimate from training runs is a rough one.
 */
import type { LoadSnapshot } from '@/lib/load-types';
import type { TrainingEntry } from '@/lib/os-types';

export type FindingTone = 'good' | 'care';

export interface Finding {
  id: 'pace' | 'long' | 'fitness' | 'consistency' | 'volume' | 'start';
  /** The number of the finding, short enough for a large display: "82%", "+12%", "4.5". */
  big: string;
  tone: FindingTone;
  title: string;
  detail: string;
  /** One thing to do. */
  fix: string;
}

export interface FindingsResult {
  /** Always 3 items. */
  findings: Finding[];
  /** Runs in the window that the findings read. */
  runs: number;
  /** Weeks in the window with a run. */
  activeWeeks: number;
  /** Average run miles of the weeks in the window, 1 decimal. For the first week goal. */
  avgWeekMiles: number;
  /** The best recent effort, for a race estimate. Absent with no run of 3 mi or more. */
  effort?: { miles: number; seconds: number; date: string };
}

const WINDOW_WEEKS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

function shift(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function mondayOf(ymd: string): string {
  const day = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return shift(ymd, -((day + 6) % 7));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

interface Run {
  date: string;
  miles: number;
  /** Seconds for each mile. Absent when the run has no time. */
  pace?: number;
  seconds?: number;
}

function runsOf(entries: TrainingEntry[], from: string, to: string): Run[] {
  const runs: Run[] = [];
  for (const e of entries) {
    if (e.kind !== 'run' || e.date < from || e.date > to) continue;
    const miles = e.distanceMi ?? 0;
    if (!(miles >= 0.5)) continue;
    const seconds = e.durationSec && e.durationSec > 0 ? e.durationSec : undefined;
    const pace = seconds ? seconds / miles : undefined;
    // A pace outside 4:00 to 20:00 a mile is a bad record (a paused watch, a drive), not a run pace.
    runs.push({ date: e.date, miles, seconds, pace: pace && pace >= 240 && pace <= 1200 ? pace : undefined });
  }
  return runs;
}

/** "1 run", "2 runs". */
function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * The three findings of the last 8 full weeks before the week of `today`, plus the days of this week.
 * `load` is the training-load snapshot of the same athlete, when one exists.
 */
export function trainingFindings(entries: TrainingEntry[], today: string, load?: LoadSnapshot | null): FindingsResult {
  const thisMonday = mondayOf(today);
  const from = shift(thisMonday, -7 * WINDOW_WEEKS);
  const runs = runsOf(entries, from, today);
  // The full weeks only: this week is not over, so it would look like a low week.
  const fullRuns = runs.filter((r) => r.date < thisMonday);
  const byWeek = new Map<string, Run[]>();
  for (const r of fullRuns) {
    const week = mondayOf(r.date);
    byWeek.set(week, [...(byWeek.get(week) ?? []), r]);
  }
  const weeks = [...byWeek.values()];
  const activeWeeks = weeks.length;
  const totalMiles = fullRuns.reduce((sum, r) => sum + r.miles, 0);
  // An athlete whose first run is inside the window is new (to running or to the log): the weeks before that run
  // are not missed weeks, so they do not count in an average.
  const older = entries.some((e) => e.kind === 'run' && e.date < from);
  const firstRun = fullRuns.reduce((min, r) => (r.date < min ? r.date : min), thisMonday);
  const spanWeeks = older || fullRuns.length === 0 ? WINDOW_WEEKS : Math.max(1, Math.min(WINDOW_WEEKS, Math.round((Date.parse(thisMonday) - Date.parse(mondayOf(firstRun))) / (7 * DAY_MS))));
  const avgWeekMiles = round1(totalMiles / spanWeeks);

  const found: Finding[] = [];

  // 1. Pace variety: the share of miles within 20 seconds a mile of the middle pace.
  const paced = fullRuns.filter((r) => r.pace !== undefined);
  const pacedMiles = paced.reduce((sum, r) => sum + r.miles, 0);
  if (paced.length >= 8 && pacedMiles > 0) {
    // The middle pace by miles, so a long run counts for its length.
    const mid = median(paced.flatMap((r) => Array<number>(Math.max(1, Math.round(r.miles))).fill(r.pace as number)));
    const near = paced.filter((r) => Math.abs((r.pace as number) - mid) <= 20).reduce((sum, r) => sum + r.miles, 0);
    const share = Math.round((near / pacedMiles) * 100);
    // A clear fast group (a tempo or interval day) is the correct pattern, also when most miles are at the easy pace.
    const fast = paced.filter((r) => (r.pace as number) < mid - 45).reduce((sum, r) => sum + r.miles, 0);
    const hasHardDay = fast / pacedMiles >= 0.1;
    if (share >= 70 && !hasHardDay) {
      found.push({
        id: 'pace',
        big: `${share}%`,
        tone: 'care',
        title: 'Almost all your miles are at one pace',
        detail: `${share}% of your miles are within 20 seconds a mile of your middle pace. Easy days and hard days look the same.`,
        fix: 'Make one run a week clearly faster, and keep the others easy enough to talk.',
      });
    } else if (hasHardDay) {
      const hard = Math.round((fast / pacedMiles) * 100);
      found.push({
        id: 'pace',
        big: `${hard}%`,
        tone: 'good',
        title: 'Your hard days are clearly hard',
        detail: `${hard}% of your miles are much faster than your middle pace, and the others are easy. That is the pattern that works.`,
        fix: 'Keep it. Most runners do not.',
      });
    } else {
      found.push({
        id: 'pace',
        big: `${share}%`,
        tone: 'good',
        title: 'Your paces have range',
        detail: `Only ${share}% of your miles are at your middle pace. You already run easy days easy and hard days hard.`,
        fix: 'Keep it. Most runners do not.',
      });
    }
  }

  // 2. The long run as a share of the week. A week with one or two runs says nothing here: its share is high by count alone.
  const shares = weeks
    .filter((week) => week.length >= 3)
    .map((week) => Math.max(...week.map((r) => r.miles)) / week.reduce((sum, r) => sum + r.miles, 0));
  if (shares.length >= 3) {
    const share = Math.round((shares.reduce((a, b) => a + b, 0) / shares.length) * 100);
    if (share > 40) {
      found.push({
        id: 'long',
        big: `${share}%`,
        tone: 'care',
        title: 'Your long run is too much of your week',
        detail: `Your longest run is ${share}% of your weekly miles on average. Above about 40%, one run carries too much of the load.`,
        fix: 'Add one short run in the middle of the week before you add to the long run.',
      });
    } else {
      found.push({
        id: 'long',
        big: `${share}%`,
        tone: 'good',
        title: 'Your long run fits your week',
        detail: `Your longest run is ${share}% of your weekly miles on average. That is a balanced week.`,
        fix: share <= 30 ? 'You have room to make the long run longer.' : 'Keep the long run at this share as you add miles.',
      });
    }
  }

  // 3. Fitness trend. The load model when it has enough history, else the miles of the last 4 weeks against the 4 before.
  const usable = !!load && load.verdict !== 'warmup' && Number.isFinite(load.fitness) && load.fitness - load.fitnessChange28 > 5;
  if (usable && load) {
    const before = load.fitness - load.fitnessChange28;
    const change = Math.round((load.fitnessChange28 / before) * 100);
    const form = Math.round(load.form);
    const tired = form <= -10;
    found.push({
      id: 'fitness',
      big: `${change >= 0 ? '+' : ''}${change}%`,
      tone: change >= 0 ? 'good' : 'care',
      title: change >= 3 ? 'You are fitter than 4 weeks ago' : change <= -3 ? 'Your fitness is down from 4 weeks ago' : 'Your fitness is steady',
      detail: `Fitness is ${Math.round(load.fitness)}, from ${Math.round(before)} four weeks ago. Form is ${form}${tired ? ': you carry some fatigue' : ''}.`,
      fix: tired ? 'One lighter week, then you are ready to build.' : change <= -3 ? 'Two steady weeks bring it back.' : 'You are ready to build.',
    });
  } else {
    const split = shift(thisMonday, -7 * 4);
    const recent = fullRuns.filter((r) => r.date >= split).reduce((sum, r) => sum + r.miles, 0);
    const earlier = fullRuns.filter((r) => r.date < split).reduce((sum, r) => sum + r.miles, 0);
    // The earlier 4 weeks must be a full block: a history that starts inside them would look like a large jump.
    const earlierFull = older || firstRun < shift(split, -21);
    if (earlierFull && earlier >= 8 && recent > 0) {
      const change = Math.round(((recent - earlier) / earlier) * 100);
      const fast = change > 30;
      found.push({
        id: 'volume',
        big: `${change >= 0 ? '+' : ''}${change}%`,
        tone: fast || change < -15 ? 'care' : 'good',
        title: fast ? 'Your miles went up fast' : change < -15 ? 'Your miles are down' : change >= 5 ? 'Your miles are building' : 'Your miles are steady',
        detail: `${Math.round(recent)} miles in the last 4 weeks, ${Math.round(earlier)} in the 4 before.`,
        fix: fast ? 'Hold this level for two weeks before you add more.' : change < -15 ? 'Come back in steps of about 10% a week.' : 'A good base to build on.',
      });
    }
  }

  // Fillers, so a short history still gets three findings.
  if (found.length < 3 && activeWeeks > 0) {
    const perWeek = round1(fullRuns.length / spanWeeks);
    const steady = activeWeeks >= spanWeeks - 1;
    found.push({
      id: 'consistency',
      big: `${activeWeeks}/${spanWeeks}`,
      tone: steady ? 'good' : 'care',
      title: steady ? 'You show up every week' : 'Some weeks have no run',
      detail: `You ran in ${activeWeeks} of the last ${plural(spanWeeks, 'week')}, ${plural(perWeek, 'run')} a week on average.`,
      fix: steady ? 'Consistency is the hard part, and you have it.' : 'Two short runs in a thin week keep your fitness.',
    });
  }
  if (found.length < 3 && fullRuns.length > 0) {
    const longest = Math.max(...fullRuns.map((r) => r.miles));
    found.push({
      id: 'volume',
      big: String(round1(avgWeekMiles)),
      tone: 'good',
      title: 'Your weekly miles',
      detail: `${plural(round1(avgWeekMiles), 'mile')} a week on average, with a longest run of ${plural(round1(longest), 'mile')}.`,
      fix: 'This is your base. The plan starts here, not above it.',
    });
  }
  while (found.length < 3) {
    const first = found.length === 0;
    found.push({
      id: 'start',
      big: first ? String(runs.length) : found.length === 1 ? '3' : '10%',
      tone: 'good',
      title: first ? (runs.length > 0 ? 'Your first week' : 'A clean start') : found.length === 1 ? 'Three runs make a week' : 'Build in small steps',
      detail: first
        ? runs.length > 0
          ? 'Your first full week is not over yet, so the findings start next week.'
          : 'Strava has no runs with a distance from the last 8 weeks, so there is nothing to fix yet.'
        : found.length === 1
          ? 'Three runs a week is enough for the findings to mean something.'
          : 'About 10% more each week is a step your body can take.',
      fix: first ? (runs.length > 0 ? 'Keep going: one full week is enough for the first finding.' : 'Log three runs and come back: the findings fill in.') : found.length === 1 ? 'Short runs count.' : 'The week goal keeps the step small.',
    });
  }

  // The best effort: the run of 3 miles or more with the best pace for its length, on the scale of a 10K.
  // Only the last 4 weeks say what the athlete can do today. A record far faster than the others is a bad record
  // (a ride saved as a run), so it is not used.
  let effort: FindingsResult['effort'];
  let bestTen = Infinity;
  const recentFrom = shift(thisMonday, -28);
  const allPaces = runs.filter((r) => r.pace !== undefined).map((r) => r.pace as number);
  const floorPace = allPaces.length >= 4 ? median(allPaces) * 0.75 : 0;
  const recentRuns = runs.filter((r) => r.date >= recentFrom);
  for (const r of recentRuns.some((x) => x.pace !== undefined && x.miles >= 3) ? recentRuns : runs) {
    if (r.pace === undefined || r.seconds === undefined || r.miles < 3 || r.pace < floorPace) continue;
    const ten = r.seconds * Math.pow(6.214 / r.miles, 1.06);
    if (ten < bestTen) {
      bestTen = ten;
      effort = { miles: r.miles, seconds: r.seconds, date: r.date };
    }
  }

  return { findings: found.slice(0, 3), runs: runs.length, activeWeeks, avgWeekMiles, ...(effort ? { effort } : {}) };
}

/** Race distances of the onboarding, in miles. */
export const RACE_MILES: Record<string, number> = { '5K': 3.107, '10K': 6.214, Half: 13.109, Marathon: 26.219 };

/**
 * A rough race time from one effort, with Riegel's rule. Past the marathon the pace slows more than the rule says,
 * so an ultra gets a second factor. null when the input is not usable.
 */
export function raceEstimateSec(effort: { miles: number; seconds: number } | undefined, raceMiles: number): number | null {
  if (!effort || !(effort.miles >= 3) || !(effort.seconds > 0) || !(raceMiles >= 1) || raceMiles > 250) return null;
  const MARATHON = 26.219;
  if (raceMiles <= MARATHON) return Math.round(effort.seconds * Math.pow(raceMiles / effort.miles, 1.06));
  // Past the marathon the time grows faster than the rule says: walk breaks, aid stations and the night.
  // The curve starts at the marathon time, so there is no step at 26.2 miles.
  const marathon = effort.seconds * Math.pow(MARATHON / effort.miles, 1.06);
  return Math.round(marathon * Math.pow(raceMiles / MARATHON, 1.35));
}

/** "24:10" under an hour, "1:52" from an hour. */
export function raceTimeText(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 3600) return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  const minutes = Math.round(total / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
