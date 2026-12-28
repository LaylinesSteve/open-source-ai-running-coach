/**
 * The long-run ladder as rungs. Pure, and safe for client components.
 *
 * The ladder goes from 0 miles at the bottom to the race distance at the top. Each long run in the log is a rung at
 * the height of its miles, each long run that the plan still asks for is an open rung, and the race is the top rung.
 * Runs of about the same length share one rung, so the ladder shows how high the athlete climbed, not how many weeks passed.
 */

import type { OsLadder, OsLadderWeek } from './os-types';

/** The share of the planned long run that counts as done. The same share as a run day of the plan. */
export const DONE_SHARE = 0.9;
/** A week's longest run below this is not a long run, and gets no rung. */
export const MIN_RUNG_MILES = 3;

export type RungKind = 'done' | 'plan' | 'race';
/** What a rung measures: the longest single run of a week, or the best two days in a row of a week. */
export type LadderMode = 'day' | 'pair';

export interface RungRun {
  mi: number;
  /** The day of the run, or the Monday of its week when the day is not known. */
  date: string;
  /** True when `date` is the Monday of the week. */
  week: boolean;
}

export interface Rung {
  /** A stable id: the kind and the whole mile. */
  id: string;
  kind: RungKind;
  /** The height of the rung, in miles. For 'done' the longest run of the rung. */
  mi: number;
  /** 'done': the runs of this rung, longest first. */
  runs: RungRun[];
  /** 'plan' and 'done': the weeks that still plan a long run of this length, oldest first, each with the miles of the plan. */
  planned: { weekStart: string; mi: number }[];
  /** The highest rung the athlete reached. */
  best?: boolean;
  /** The lowest open rung above the best one. */
  next?: boolean;
}

export interface LadderView {
  /** The miles at the top of the ladder: the race, or a round number above every rung. */
  top: number;
  raceMiles: number | undefined;
  /** Lowest first. */
  rungs: Rung[];
  best: Rung | null;
  next: Rung | null;
  mode: LadderMode;
  /** Mode 'day': the best two days in a row, when they add miles to the longest run. */
  pair: { mi: number; weekStart: string } | null;
  /** Mode 'pair': the longest single run, when it is less than the best two days. */
  single: { mi: number; date: string; week: boolean } | null;
  hasPlan: boolean;
  /** The Monday of the race week, when the plan has one that is not over. */
  raceWeek: string | null;
}

function mondayOf(ymd: string): string {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(ms)) return ymd;
  const dow = new Date(ms).getUTCDay();
  return new Date(ms - ((dow + 6) % 7) * 86400000).toISOString().slice(0, 10);
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function ladderView(ladder: OsLadder | undefined | null, today: string, mode: LadderMode = 'day'): LadderView {
  const weeks: OsLadderWeek[] = (Array.isArray(ladder?.weeks) ? ladder!.weeks : []).filter((w) => w && typeof w.weekStart === 'string');
  const raceMiles = num(ladder?.raceMiles) > 0 ? num(ladder?.raceMiles) : undefined;
  const thisMonday = mondayOf(today);
  const hasPlan = weeks.some((w) => typeof w.num === 'number');

  // Runs that round to the same whole mile share a rung. The open rungs of the plan have a map of their own:
  // a planned run that is longer than the run on the same whole mile is a rung still to climb.
  const doneAt = new Map<number, Rung>();
  const planAt = new Map<number, Rung>();
  const rungIn = (map: Map<number, Rung>, kind: RungKind, mi: number): Rung => {
    const key = Math.round(mi);
    let rung = map.get(key);
    if (!rung) {
      rung = { id: `${kind}-${key}`, kind, mi, runs: [], planned: [] };
      map.set(key, rung);
    }
    return rung;
  };

  let pair: LadderView['pair'] = null;
  let single: LadderView['single'] = null;
  let raceWeek: string | null = null;
  /** The race itself, when it is in the log: it goes on the race rung, not on a rung of its own. */
  let raceRun: RungRun | null = null;
  for (const w of weeks) {
    const later = w.weekStart > thisMonday;
    const now = w.weekStart === thisMonday;
    const longMi = later ? 0 : num(w.longMi);
    // Two days are never less than the long day of the week.
    const pairMi = later ? 0 : Math.max(num(w.pairMi), longMi);
    const ran = mode === 'pair' ? pairMi : longMi;
    const plan = mode === 'pair' ? num(w.planPairMi) || num(w.planLongMi) : num(w.planLongMi);
    if (w.race && (later || now)) raceWeek = w.weekStart;

    const longRun: RungRun = { mi: longMi, date: w.longDate || w.weekStart, week: !w.longDate };
    // The two days of a week have no day of their own: the rung names the week.
    const run: RungRun = mode === 'pair' ? { mi: ran, date: w.weekStart, week: true } : longRun;
    // The race is one run, in each mode.
    if (w.race && raceMiles && longMi >= DONE_SHARE * raceMiles) raceRun = longRun;
    else if (ran >= MIN_RUNG_MILES) rungIn(doneAt, 'done', ran).runs.push(run);

    if (!w.race && pairMi > longMi + 0.05 && pairMi > (pair?.mi ?? 0)) pair = { mi: pairMi, weekStart: w.weekStart };
    if (!w.race && longMi > (single?.mi ?? 0)) single = { mi: longMi, date: longRun.date, week: longRun.week };

    // A long run of the plan that is still to do. The race has its own rung.
    const open = !w.race && plan >= MIN_RUNG_MILES && (later || (now && ran < DONE_SHARE * plan));
    if (open) rungIn(planAt, 'plan', plan).planned.push({ weekStart: w.weekStart, mi: plan });
  }

  for (const rung of doneAt.values()) {
    rung.runs.sort((a, b) => b.mi - a.mi || b.date.localeCompare(a.date));
    rung.mi = rung.runs[0].mi;
  }
  // A planned run that the athlete already ran (the same whole mile, and not longer than that run) is no new rung:
  // the done rung says that the plan asks for it again.
  for (const [key, rung] of planAt) {
    const done = doneAt.get(key);
    const again = done ? rung.planned.filter((p) => p.mi <= done.mi + 0.05) : [];
    if (done && again.length) {
      done.planned.push(...again);
      rung.planned = rung.planned.filter((p) => p.mi > done.mi + 0.05);
    }
    if (!rung.planned.length) planAt.delete(key);
    else rung.mi = Math.max(...rung.planned.map((p) => p.mi));
  }
  const rungs = [...doneAt.values(), ...planAt.values()];
  for (const rung of rungs) rung.planned.sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  rungs.sort((a, b) => a.mi - b.mi);

  const race: Rung | null = raceMiles ? { id: 'race', kind: 'race', mi: raceMiles, runs: raceRun ? [raceRun] : [], planned: [] } : null;
  const done = rungs.filter((r) => r.kind === 'done');
  // The race in the log is the highest rung a runner can reach on this ladder.
  const best = race && raceRun ? race : done.length ? done[done.length - 1] : null;
  if (best) best.best = true;
  const bestMi = raceRun ? (raceRun as RungRun).mi : best?.mi ?? 0;
  // The other measure shows as a mark beside the ladder, only when it differs from the best rung.
  if (mode === 'pair' || (pair && pair.mi <= bestMi + 0.05)) pair = null;
  if (mode === 'day' || raceRun || (single && (single.mi < MIN_RUNG_MILES || single.mi >= bestMi - 0.05))) single = null;

  const next = raceRun ? null : rungs.find((r) => r.kind === 'plan' && r.mi > bestMi + 0.05) ?? null;
  if (next) next.next = true;

  const highest = rungs.length ? rungs[rungs.length - 1].mi : 0;
  // The race is the top of the ladder. A run or two days longer than the race sit at the top rung.
  // With no race length the ladder ends a little above the highest rung, at a round number.
  const top = raceMiles ?? Math.max(10, Math.ceil((Math.max(highest, pair?.mi ?? 0) * 1.15) / 5) * 5);
  if (race) rungs.push(race);
  // In the order of the drawing: a run longer than the race sits at the top, after the race rung.
  rungs.sort((a, b) => Math.min(a.mi, top) - Math.min(b.mi, top) || a.mi - b.mi);

  return { top, raceMiles, rungs, best, next, mode, pair, single, hasPlan, raceWeek };
}

/**
 * Which rungs get a label, and how far up the label moves. Rungs can be closer than a line of text, so labels go to
 * the most important rungs first (the race, the best rung, the next rung, then the open rungs, then the rest from
 * the top), and a rung whose label would touch a placed one stays without a label. The next rung is the one the card
 * is about: when only the label of the best rung is in its way, its label moves up to make room.
 * `pxPerMile` is the scale of the drawing and `gap` the room a label needs. The value is the move up, in px.
 */
export function labelledRungs(rungs: Rung[], pxPerMile: number, gap: number, top = Infinity): Map<string, number> {
  const rank = (r: Rung) => (r.kind === 'race' ? 0 : r.best ? 1 : r.next ? 2 : r.kind === 'plan' ? 3 : 4);
  const order = [...rungs].sort((a, b) => rank(a) - rank(b) || b.mi - a.mi);
  const placed: number[] = [];
  const out = new Map<string, number>();
  const free = (y: number) => !placed.some((p) => Math.abs(p - y) < gap);
  for (const rung of order) {
    const y = Math.min(top, rung.mi) * pxPerMile;
    let at = y;
    if (!free(at) && rung.next) {
      const below = Math.max(...placed.filter((p) => p <= y));
      at = below + gap;
    }
    if (!free(at)) continue;
    placed.push(at);
    out.set(rung.id, at - y);
  }
  return out;
}
