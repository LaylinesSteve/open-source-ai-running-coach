/**
 * The season timeline of the Athlete OS: the weeks of the linked plan as bands of phases.
 *
 * Pure functions with type imports only, so a client component can import the file.
 * Dates are local YYYY-MM-DD strings. All date maths is on UTC days: the time zone of the machine has no effect.
 */

import type { OsPlanInfo, OsPlanWeek, OsWeekDay } from './os-types';

const DAY_MS = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export type TimelineWhen = 'past' | 'now' | 'later';
export type TimelineKind = 'training' | 'taper' | 'race';

/** One week of the plan. */
export type TimelineWeek = {
  num: number;
  /** Monday of the week, and its Sunday. */
  start: string;
  end: string;
  /** The phase text of the plan, as written. '' when the plan has none. */
  phase: string;
  raceWeek: boolean;
  goalMid?: number;
  when: TimelineWhen;
};

/** Consecutive weeks with the same phase. */
export type TimelineBand = {
  /** The normalised phase: 'build', 'taper', 'race week', 'training'. */
  key: string;
  /** The name to show: "Build", "Taper", "Race week". */
  name: string;
  kind: TimelineKind;
  /** Plan week numbers of the first and the last week. */
  firstWeek: number;
  lastWeek: number;
  /** First day and last day, YYYY-MM-DD. */
  start: string;
  end: string;
  /** The number of weeks. */
  weeks: number;
  /** The texts after ":" in the phase texts, each one once, in order. */
  focus: string[];
  when: TimelineWhen;
  /** The index of the first week of the band in `weeks` of the timeline. */
  firstIndex: number;
};

/** A point on the strip: the band, and how far across that band (0 at its left edge, 1 at its right edge). */
export type TimelineSpot = { band: number; inBand: number };

export type SeasonTimeline = {
  /** 'none': no plan, or a plan with no weeks. 'finished': the plan is over. 'ok': the plan is to come or in progress. */
  state: 'none' | 'ok' | 'finished';
  weeks: TimelineWeek[];
  bands: TimelineBand[];
  /** First and last day of all the weeks. '' with no weeks. */
  start: string;
  end: string;
  /** The race date of the plan. '' when the plan has no valid date. */
  raceDate: string;
  /** The race date across the whole span, 0 to 1. A date outside the span is at the nearest end. null with no valid date. */
  racePos: number | null;
  raceSpot: TimelineSpot | null;
  /** Today across the whole span, 0 to 1 (the middle of the day), or before the first day, or after the last day. */
  todayPos: number | 'before' | 'after';
  todaySpot: TimelineSpot | null;
  /** Days from today to the race. Negative after the race. null with no valid race date. */
  daysToGo: number | null;
  /** Full weeks from today to the race, never below 0. null with no valid race date. */
  weeksToGo: number | null;
  /** The index of the band of today. -1 before the plan and after it. */
  current: number;
  /** The week of today in its band, from 1. 0 with no current band. */
  weekInBand: number;
  /** The index of the band after the current one. Before the plan: 0. -1 when there is none. */
  next: number;
  /** Days from today to the first day of the next band. null with no next band. */
  nextInDays: number | null;
};

/** UTC milliseconds of a YYYY-MM-DD string. NaN for anything else. */
function ms(ymd: string | undefined | null): number {
  if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return NaN;
  const t = Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));
  // Date.UTC rolls "2026-02-31" over to March. Such a string is not a date.
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === ymd ? t : NaN;
}

export function isYmd(ymd: string | undefined | null): ymd is string {
  return Number.isFinite(ms(ymd));
}

export function addDays(ymd: string, days: number): string {
  const t = ms(ymd);
  return Number.isFinite(t) ? new Date(t + days * DAY_MS).toISOString().slice(0, 10) : ymd;
}

/** Days from `from` to `to`. NaN when one of them is not a date. */
export function daysBetween(from: string, to: string): number {
  return Math.round((ms(to) - ms(from)) / DAY_MS);
}

export function mondayOf(ymd: string): string {
  const t = ms(ymd);
  if (!Number.isFinite(t)) return ymd;
  return addDays(ymd, -((new Date(t).getUTCDay() + 6) % 7));
}

/** "Feb 3". With `year`: "Feb 3, 2027". The input comes back when it is not a date. */
export function fmtDay(ymd: string, year = false): string {
  if (!isYmd(ymd)) return ymd;
  const text = `${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${Number(ymd.slice(8, 10))}`;
  return year ? `${text}, ${ymd.slice(0, 4)}` : text;
}

/** The phase of a week as a key, a name and a focus. "Build: hill strength" gives build, "Build", "hill strength". */
export function normalisePhase(phase: string | undefined | null, raceWeek?: boolean): { key: string; name: string; kind: TimelineKind; focus: string } {
  const raw = typeof phase === 'string' ? phase : '';
  const cut = raw.indexOf(':');
  const head = (cut >= 0 ? raw.slice(0, cut) : raw).replace(/\s+/g, ' ').trim();
  const focus = cut >= 0 ? raw.slice(cut + 1).replace(/\s+/g, ' ').trim() : '';
  const low = head.toLowerCase();
  if (raceWeek || low === 'race week' || low === 'race') return { key: 'race week', name: 'Race week', kind: 'race', focus };
  // "Taper 1", "Taper 2", "Tapering".
  if (low.startsWith('taper')) return { key: 'taper', name: 'Taper', kind: 'taper', focus };
  // The last full week is the end of the peak.
  if (low === 'last full week' || low === 'peak') return { key: 'peak', name: 'Peak', kind: 'training', focus };
  if (!low) return { key: 'training', name: 'Training', kind: 'training', focus };
  return { key: low, name: head.charAt(0).toUpperCase() + head.slice(1), kind: 'training', focus };
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

const EMPTY: SeasonTimeline = {
  state: 'none',
  weeks: [],
  bands: [],
  start: '',
  end: '',
  raceDate: '',
  racePos: null,
  raceSpot: null,
  todayPos: 'before',
  todaySpot: null,
  daysToGo: null,
  weeksToGo: null,
  current: -1,
  weekInBand: 0,
  next: -1,
  nextInDays: null,
};

/**
 * The timeline of the plan from the snapshot of the page.
 * The weeks are: the past weeks, the current week (only when the plan is in progress), the later weeks.
 */
export function buildTimeline(
  plan: OsPlanInfo | null | undefined,
  week: OsWeekDay[] | undefined,
  pastWeeks: OsPlanWeek[] | undefined,
  planWeeks: OsPlanWeek[] | undefined,
  today: string,
): SeasonTimeline {
  if (!plan) return { ...EMPTY };
  const raceDate = isYmd(plan.raceDate) ? plan.raceDate : '';
  const todayOk = isYmd(today);
  const daysToGo = raceDate && todayOk ? daysBetween(today, raceDate) : null;
  const weeksToGo = daysToGo === null ? null : Math.max(0, Math.floor(daysToGo / 7));
  const base = { ...EMPTY, raceDate, daysToGo, weeksToGo };

  type Raw = { num: number; start: string; phase: string; raceWeek: boolean; goalMid?: number };
  const raw: Raw[] = [];
  const seen = new Set<number>();
  const push = (w: Raw) => {
    if (!Number.isFinite(w.num) || seen.has(w.num)) return;
    seen.add(w.num);
    raw.push(w);
  };
  const other = (w: OsPlanWeek): Raw => ({
    num: w.num,
    start: isYmd(w.days?.[0]?.date) ? w.days[0].date : '',
    phase: w.phase ?? '',
    raceWeek: !!w.raceWeek,
    goalMid: typeof w.goalMid === 'number' ? w.goalMid : undefined,
  });
  (pastWeeks ?? []).forEach((w) => push(other(w)));
  if (plan.weekNum >= 1 && plan.weekNum <= plan.totalWeeks) {
    push({
      num: plan.weekNum,
      start: isYmd(week?.[0]?.date) ? week![0].date : todayOk ? mondayOf(today) : '',
      phase: plan.weekPhase ?? '',
      raceWeek: !!plan.weekRace,
      goalMid: typeof plan.weekGoalMid === 'number' ? plan.weekGoalMid : undefined,
    });
  }
  (planWeeks ?? []).forEach((w) => push(other(w)));
  if (!raw.length) return { ...base, state: plan.weekNum > plan.totalWeeks ? 'finished' : 'none' };

  // A week with no date gets one from a week that has a date, by its number. With no dated week, the race week gives the date.
  const anchor = raw.find((w) => w.start) ?? (raceDate ? { num: plan.totalWeeks, start: mondayOf(raceDate) } : null);
  if (!anchor) return { ...base, state: 'none' };
  const weeks: TimelineWeek[] = raw.map((w) => {
    const start = w.start || addDays(anchor.start, (w.num - anchor.num) * 7);
    const end = addDays(start, 6);
    const when: TimelineWhen = !todayOk ? 'later' : end < today ? 'past' : start > today ? 'later' : 'now';
    return { num: w.num, start, end, phase: w.phase, raceWeek: w.raceWeek, goalMid: w.goalMid, when };
  });

  const bands: TimelineBand[] = [];
  weeks.forEach((w, i) => {
    const p = normalisePhase(w.phase, w.raceWeek);
    const last = bands[bands.length - 1];
    if (last && last.key === p.key) {
      last.lastWeek = w.num;
      last.end = w.end;
      last.weeks += 1;
      if (p.focus && !last.focus.some((f) => f.toLowerCase() === p.focus.toLowerCase())) last.focus.push(p.focus);
      if (w.when === 'now') last.when = 'now';
      else if (w.when === 'later' && last.when === 'past') last.when = 'later';
    } else {
      bands.push({ key: p.key, name: p.name, kind: p.kind, firstWeek: w.num, lastWeek: w.num, start: w.start, end: w.end, weeks: 1, focus: p.focus ? [p.focus] : [], when: w.when, firstIndex: i });
    }
  });
  // A band with a past week and a later week, and no week of today, has a gap in its dates. It counts as later.

  const start = weeks[0].start;
  const end = weeks[weeks.length - 1].end;
  const n = weeks.length;
  const bandOf = (weekIndex: number) => bands.findIndex((b) => weekIndex >= b.firstIndex && weekIndex < b.firstIndex + b.weeks);
  /** A date as a spot on the strip. The strip has one equal part for each week. */
  const spot = (ymd: string): { pos: number; spot: TimelineSpot } | null => {
    if (!isYmd(ymd)) return null;
    let i = weeks.findIndex((w) => ymd >= w.start && ymd <= w.end);
    let part = 0;
    if (i >= 0) part = (daysBetween(weeks[i].start, ymd) + 0.5) / 7;
    else if (ymd < start) i = 0;
    else {
      // After the last day, or in a gap between two weeks: the end of the last week before the date.
      for (let k = n - 1; k >= 0; k--) {
        if (weeks[k].end < ymd) {
          i = k;
          break;
        }
      }
      if (i < 0) i = 0;
      else part = 1;
    }
    const b = bandOf(i);
    return { pos: clamp01((i + part) / n), spot: { band: b, inBand: clamp01((i - bands[b].firstIndex + part) / bands[b].weeks) } };
  };

  const race = raceDate ? spot(raceDate) : null;
  const nowIndex = weeks.findIndex((w) => w.when === 'now');
  const before = todayOk && today < start;
  const after = todayOk && today > end;
  const todayAt = todayOk && !before && !after ? spot(today) : null;
  const current = nowIndex >= 0 ? bandOf(nowIndex) : -1;
  // Between two weeks with a gap, the next band is the first one that starts after today.
  const next = current >= 0 ? (current + 1 < bands.length ? current + 1 : -1) : todayOk ? bands.findIndex((b) => b.start > today) : -1;
  const finished = plan.weekNum > plan.totalWeeks || after;

  return {
    state: finished ? 'finished' : 'ok',
    weeks,
    bands,
    start,
    end,
    raceDate,
    racePos: race ? race.pos : null,
    raceSpot: race ? race.spot : null,
    todayPos: before || !todayOk ? 'before' : after ? 'after' : todayAt ? todayAt.pos : 'before',
    todaySpot: todayAt ? todayAt.spot : null,
    daysToGo,
    weeksToGo,
    current,
    weekInBand: current >= 0 ? nowIndex - bands[current].firstIndex + 1 : 0,
    next,
    nextInDays: next >= 0 && todayOk ? daysBetween(today, bands[next].start) : null,
  };
}

/** "3 weeks", "1 week", "5 days", "1 day". */
export function spanText(days: number): string {
  const d = Math.max(0, Math.round(days));
  if (d >= 14 || (d >= 7 && d % 7 === 0)) {
    const w = Math.floor(d / 7);
    return `${w} week${w === 1 ? '' : 's'}`;
  }
  return `${d} day${d === 1 ? '' : 's'}`;
}

/** The sentence of one band: "Build: weeks 9 to 16, Feb 3 to Mar 30. Focus: hill strength." */
export function bandText(band: TimelineBand, t?: Pick<SeasonTimeline, 'raceDate' | 'weekInBand' | 'current' | 'bands'>): string {
  const weeks = band.weeks === 1 ? `week ${band.firstWeek}` : `weeks ${band.firstWeek} to ${band.lastWeek}`;
  let text = `${band.name}: ${weeks}, ${fmtDay(band.start)} to ${fmtDay(band.end)}.`;
  if (band.focus.length) text += ` Focus: ${band.focus.join(', ')}.`;
  if (t && t.raceDate && band.kind === 'race' && t.raceDate >= band.start && t.raceDate <= band.end) text += ` Race day is ${fmtDay(t.raceDate)}.`;
  if (band.when === 'past') text += ' Done.';
  else if (band.when === 'now') {
    const mine = t && t.current >= 0 && t.bands[t.current] === band && t.weekInBand > 0;
    text += mine && band.weeks > 1 ? ` You are in week ${t!.weekInBand} of ${band.weeks} of this phase.` : ' You are here now.';
  }
  return text;
}

/** The whole strip in one sentence, for a screen reader and for the line over the strip. */
export function timelineSummary(t: SeasonTimeline, raceName?: string): string {
  if (!t.bands.length) return '';
  const parts = t.bands.map((b) => `${b.name} ${b.weeks} wk`).join(', ');
  const race = t.raceDate ? ` to ${raceName?.trim() || 'race day'} on ${fmtDay(t.raceDate)}` : '';
  const here =
    t.current >= 0
      ? t.bands[t.current].weeks > 1
        ? ` You are in ${t.bands[t.current].name}, week ${t.weekInBand} of ${t.bands[t.current].weeks}.`
        : ` You are in ${t.bands[t.current].name}.`
      : t.todayPos === 'before'
        ? ` The plan starts ${fmtDay(t.start)}.`
        : t.todayPos === 'after'
          ? ' The plan is finished.'
          : '';
  return `Your ${t.weeks.length}-week plan${race}: ${parts}.${here}`;
}
