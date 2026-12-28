/**
 * Unified training log: Strava activities, attended gym classes and in-app strength sessions as one list.
 * Pure. The log is derived on each read, so a change to a dedupe rule needs no migration.
 */

import {
  DEDUPE,
  GYM_LIKE_SPORTS,
  OS_VIEW,
  type EntryKind,
  type GymClass,
  type OsLinks,
  type StrengthEntry,
  type StravaEntry,
  type TrainingEntry,
  type WeekLoad,
} from '@/lib/os-types';
import { countsTowardRunningVolume, type StravaActivity } from '@/lib/strava';
import { findWorkout, sessionSummary, type StrengthSession, type StrengthWorkout } from '@/lib/strength';

const DAY_MS = 24 * 60 * 60 * 1000;

function sportKey(sportType?: string): string {
  return (sportType ?? '').replace(/\s+/g, '').toLowerCase();
}

export function activityKind(sportType?: string): EntryKind {
  const key = sportKey(sportType);
  // countsTowardRunningVolume counts an empty type as a run. Here an unknown type must not become run miles.
  if (!key) return 'other';
  if (countsTowardRunningVolume(key)) return 'run';
  if (/ride/.test(key)) return 'ride';
  if (/walk|hike/.test(key)) return 'walk';
  if (key === 'weighttraining') return 'strength';
  if (key === 'yoga' || key === 'pilates') return 'yoga';
  if (key === 'crossfit' || key === 'workout' || key === 'highintensityintervaltraining') return 'gym';
  return 'other';
}

export function isGymLikeSport(sportType?: string): boolean {
  return GYM_LIKE_SPORTS.includes(sportKey(sportType));
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Drops the keys with an undefined value, so a stored row and a compared row have the same shape. */
function compact<T extends object>(value: T): T {
  const out = {} as Record<string, unknown>;
  for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = v;
  return out as T;
}

export function toStravaEntry(a: StravaActivity): StravaEntry {
  const local = typeof a.start_date_local === 'string' ? a.start_date_local : '';
  const hm = local.slice(11, 16);
  const meters = finite(a.distance) ?? 0;
  const climb = finite(a.total_elevation_gain);
  return compact<StravaEntry>({
    id: a.id,
    name: typeof a.name === 'string' ? a.name : '',
    sportType: (a.sport_type || a.type || 'Activity').trim(),
    date: (local || a.start_date || '').slice(0, 10),
    startAt: a.start_date,
    startLocal: /^\d{2}:\d{2}$/.test(hm) ? hm : undefined,
    distanceMi: Math.round((meters / 1609.34) * 100) / 100,
    movingSec: finite(a.moving_time),
    elapsedSec: finite(a.elapsed_time),
    elevationFt: climb === undefined ? undefined : Math.round(climb * 3.28084),
    avgHr: finite(a.average_heartrate),
    maxHr: finite(a.max_heartrate),
    sufferScore: finite(a.suffer_score),
    calories: finite(a.calories),
    manual: a.manual === true ? true : undefined,
  });
}

export function toStrengthEntries(
  log: StrengthSession[] | undefined,
  custom: StrengthWorkout[] | undefined
): StrengthEntry[] {
  const out: StrengthEntry[] = [];
  for (const session of log ?? []) {
    if (!session || typeof session.date !== 'string') continue;
    // The tracker saves a session on each change. A session with no completed set is not training.
    const anyDone = Object.values(session.done ?? {}).some((flags) => Array.isArray(flags) && flags.some(Boolean));
    if (!anyDone && session.startedAt == null) continue;
    const workout = findWorkout(custom, session.workoutId);
    const summary = workout ? sessionSummary(workout, session) : { rows: [], volumeLb: 0 };
    out.push(
      compact<StrengthEntry>({
        workoutId: session.workoutId,
        title: workout?.title ?? 'Strength session',
        date: session.date,
        startedAt: session.startedAt ?? undefined,
        finishedAt: session.finishedAt ?? undefined,
        rows: summary.rows,
        volumeLb: summary.volumeLb,
        notes: session.notes || undefined,
      })
    );
  }
  return out;
}

function ymdToUtcMs(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/** UTC math on the date string, so the server time zone has no effect. */
export function addDaysYmd(ymd: string, days: number): string {
  return new Date(ymdToUtcMs(ymd) + days * DAY_MS).toISOString().slice(0, 10);
}

export function mondayOf(ymd: string): string {
  const dow = new Date(ymdToUtcMs(ymd)).getUTCDay();
  return addDaysYmd(ymd, -((dow + 6) % 7));
}

interface Act {
  entry: StravaEntry;
  /** Epoch seconds. NaN when the start time cannot be read; such an activity never matches by time. */
  start: number;
  dur: number;
  gymLike: boolean;
  /** Run, ride, walk and swim are never the watch copy of a class. */
  excluded: boolean;
  kind: EntryKind;
  used: boolean;
}

function overlapSec(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const v = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

function stravaNumbers(s: StravaEntry) {
  return {
    avgHr: s.avgHr,
    maxHr: s.maxHr,
    calories: s.calories,
    sufferScore: s.sufferScore,
    distanceMi: s.distanceMi > 0 ? s.distanceMi : undefined,
  };
}

function byDate<T extends { date: string }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const list = map.get(item.date);
    if (list) list.push(item);
    else map.set(item.date, [item]);
  }
  return map;
}

export function buildTrainingLog(input: {
  strava: StravaEntry[];
  gym: GymClass[];
  strength: StrengthEntry[];
  links: OsLinks;
}): TrainingEntry[] {
  const split = new Set((input.links?.splits ?? []).map((p) => p.gymId + ':' + p.stravaId));

  // A month shard read twice must not give two entries.
  const seenAct = new Set<number>();
  const acts: Act[] = [];
  for (const entry of input.strava) {
    if (seenAct.has(entry.id)) continue;
    seenAct.add(entry.id);
    const kind = activityKind(entry.sportType);
    acts.push({
      entry,
      start: Date.parse(entry.startAt) / 1000,
      dur: Math.max(0, entry.elapsedSec ?? entry.movingSec ?? 0),
      gymLike: isGymLikeSport(entry.sportType),
      excluded: kind === 'run' || kind === 'ride' || kind === 'walk' || /swim/i.test(entry.sportType),
      kind,
      used: false,
    });
  }

  const seenClass = new Set<number>();
  const classes = input.gym.filter((c) => {
    if (c.attended !== true || seenClass.has(c.id)) return false;
    seenClass.add(c.id);
    return true;
  });
  const classStart = (c: GymClass) => Date.parse(c.startAt) / 1000;
  const classMatch = new Map<number, { act: Act; match: 'time' | 'day' }>();

  // Time rule.
  const candidates: { c: GymClass; act: Act; score: number; gap: number }[] = [];
  for (const c of classes) {
    const start = classStart(c);
    const end = Date.parse(c.endAt) / 1000;
    const wStart = start - DEDUPE.padSec;
    const wEnd = (Number.isFinite(end) ? end : start + c.durationMin * 60) + DEDUPE.padSec;
    for (const act of acts) {
      if (act.excluded || split.has(c.id + ':' + act.entry.id)) continue;
      const overlap = overlapSec(act.start, act.start + act.dur, wStart, wEnd);
      if (overlap <= 0) continue;
      const ok = act.gymLike
        ? overlap >= Math.min(DEDUPE.minOverlapSec, DEDUPE.minOverlapShare * act.dur)
        : (act.kind === 'other' || act.kind === 'yoga') && act.dur >= DEDUPE.otherMinSec && overlap >= DEDUPE.minOverlapShare * act.dur;
      if (!ok) continue;
      candidates.push({
        c,
        act,
        score: 100 + Math.min(90, overlap / 60) + (act.gymLike ? 20 : 0),
        gap: Math.abs(act.start - start),
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.gap - b.gap);
  for (const cand of candidates) {
    if (cand.act.used || classMatch.has(cand.c.id)) continue;
    cand.act.used = true;
    classMatch.set(cand.c.id, { act: cand.act, match: 'time' });
  }

  // Seconds that an activity shares with a timed strength session, or 0 when the two do not match.
  // A session span can be very short (all sets ticked at the end), so half of the span is enough.
  const hasTimes = (s: StrengthEntry) => s.startedAt != null && s.finishedAt != null;
  const strengthOverlap = (s: StrengthEntry, act: Act): number => {
    if (!hasTimes(s)) return 0;
    const from = s.startedAt! / 1000;
    const to = Math.max(from, s.finishedAt! / 1000);
    const span = to - from;
    if (span < 60) return from >= act.start && from <= act.start + act.dur ? 1 : 0;
    const overlap = overlapSec(act.start, act.start + act.dur, from, to);
    return overlap > 0 && overlap >= Math.min(DEDUPE.strengthMinOverlapSec, 0.5 * span) ? overlap : 0;
  };

  // Day rule: a manual or badly timed watch entry, when the day leaves no doubt.
  const freeActsByDate = () => byDate(acts.filter((a) => !a.used && a.gymLike).map((a) => ({ date: a.entry.date, a })));
  {
    const actsOn = freeActsByDate();
    const classesOn = byDate(classes.filter((c) => !classMatch.has(c.id)));
    for (const [date, list] of classesOn) {
      const free = actsOn.get(date) ?? [];
      if (list.length !== 1 || free.length !== 1) continue;
      const c = list[0];
      const act = free[0].a;
      if (split.has(c.id + ':' + act.entry.id)) continue;
      // The watch copy of an in-app strength session belongs to that session, not to the class.
      if (input.strength.some((s) => strengthOverlap(s, act) > 0)) continue;
      const timed =
        act.dur >= DEDUPE.dayMinSec &&
        act.dur <= DEDUPE.dayMaxSec &&
        Math.abs(act.start - classStart(c)) <= DEDUPE.dayMaxGapSec;
      if (act.entry.manual !== true && !timed) continue;
      act.used = true;
      classMatch.set(c.id, { act, match: 'day' });
    }
  }

  const out: TrainingEntry[] = [];

  for (const c of classes) {
    const hit = classMatch.get(c.id);
    const s = hit?.act.entry;
    out.push(
      compact<TrainingEntry>({
        id: 'gym:' + c.id,
        date: c.date,
        startAt: c.startAt,
        startLocal: c.startLocal,
        kind: 'gym',
        title: c.name,
        sources: s ? ['gym', 'strava'] : ['gym'],
        match: hit?.match,
        // A watch record of a few minutes (or a manual entry with no time) does not shorten the class.
        durationSec: [s?.elapsedSec, s?.movingSec].find((v) => v != null && v >= DEDUPE.minOverlapSec) ?? c.durationMin * 60,
        ...(s ? stravaNumbers(s) : {}),
        gym: c,
        strava: s,
      })
    );
  }

  // In-app strength sessions against the gym-like activities that no class took.
  const seenSession = new Set<string>();
  const sessions = input.strength.filter((s) => {
    const key = s.workoutId + ':' + s.date;
    if (seenSession.has(key)) return false;
    seenSession.add(key);
    return true;
  });
  const sessionMatch = new Map<StrengthEntry, { act: Act; match: 'time' | 'day' }>();

  const strengthCands: { s: StrengthEntry; act: Act; overlap: number }[] = [];
  for (const s of sessions) {
    if (!hasTimes(s)) continue;
    for (const act of acts) {
      if (act.used || !act.gymLike) continue;
      const overlap = strengthOverlap(s, act);
      if (overlap > 0) strengthCands.push({ s, act, overlap });
    }
  }
  strengthCands.sort((a, b) => b.overlap - a.overlap);
  for (const cand of strengthCands) {
    if (cand.act.used || sessionMatch.has(cand.s)) continue;
    cand.act.used = true;
    sessionMatch.set(cand.s, { act: cand.act, match: 'time' });
  }
  {
    const actsOn = freeActsByDate();
    const sessionsOn = byDate(sessions.filter((s) => !sessionMatch.has(s)));
    for (const [date, list] of sessionsOn) {
      const free = actsOn.get(date) ?? [];
      // A session with no full time range cannot use the time rule, so the day decides.
      if (list.length !== 1 || free.length !== 1 || hasTimes(list[0])) continue;
      free[0].a.used = true;
      sessionMatch.set(list[0], { act: free[0].a, match: 'day' });
    }
  }

  for (const session of sessions) {
    const hit = sessionMatch.get(session);
    const s = hit?.act.entry;
    const own =
      hasTimes(session) && session.finishedAt! > session.startedAt!
        ? Math.round((session.finishedAt! - session.startedAt!) / 1000)
        : undefined;
    out.push(
      compact<TrainingEntry>({
        id: 'strength:' + session.workoutId + ':' + session.date,
        date: session.date,
        startAt: session.startedAt != null ? new Date(session.startedAt).toISOString() : s?.startAt,
        startLocal: s?.startLocal,
        kind: 'strength',
        title: session.title,
        sources: s ? ['strength', 'strava'] : ['strength'],
        match: hit?.match,
        durationSec: s?.elapsedSec ?? s?.movingSec ?? own,
        ...(s ? stravaNumbers(s) : {}),
        strength: session,
        strava: s,
      })
    );
  }

  for (const act of acts) {
    if (act.used) continue;
    const s = act.entry;
    const moving = act.kind === 'run' || act.kind === 'ride' || act.kind === 'walk';
    out.push(
      compact<TrainingEntry>({
        id: 'strava:' + s.id,
        date: s.date,
        startAt: s.startAt,
        startLocal: s.startLocal,
        kind: act.kind,
        title: s.name,
        sources: ['strava'],
        durationSec: moving ? s.movingSec ?? s.elapsedSec : s.elapsedSec ?? s.movingSec,
        elevationFt: s.elevationFt,
        ...stravaNumbers(s),
        strava: s,
      })
    );
  }

  // An entry with no start time sorts at noon of its day.
  const sortKey = (e: TrainingEntry) => {
    const t = e.startAt ? Date.parse(e.startAt) : NaN;
    return Number.isFinite(t) ? t : ymdToUtcMs(e.date) + DAY_MS / 2;
  };
  return out.sort((a, b) => sortKey(b) - sortKey(a) || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function weeklyLoad(entries: TrainingEntry[], today: string, weeks: number = OS_VIEW.loadWeeks): WeekLoad[] {
  const last = mondayOf(today);
  const out: WeekLoad[] = [];
  const index = new Map<string, WeekLoad>();
  for (let i = weeks - 1; i >= 0; i--) {
    const week: WeekLoad = {
      weekStart: addDaysYmd(last, -7 * i),
      runMi: 0,
      runSec: 0,
      runElevFt: 0,
      gymSessions: 0,
      gymSec: 0,
      strengthSessions: 0,
      strengthSec: 0,
      otherSec: 0,
      totalSec: 0,
    };
    out.push(week);
    index.set(week.weekStart, week);
  }
  for (const e of entries) {
    const week = index.get(mondayOf(e.date));
    if (!week) continue;
    const sec = e.durationSec ?? 0;
    week.totalSec += sec;
    if (e.kind === 'run') {
      week.runMi += e.distanceMi ?? 0;
      week.runSec += sec;
      week.runElevFt += e.elevationFt ?? 0;
    } else if (e.kind === 'gym') {
      week.gymSessions += 1;
      week.gymSec += sec;
    } else if (e.kind === 'strength') {
      week.strengthSessions += 1;
      week.strengthSec += sec;
    } else {
      week.otherSec += sec;
    }
  }
  for (const week of out) week.runMi = Math.round(week.runMi * 10) / 10;
  return out;
}
