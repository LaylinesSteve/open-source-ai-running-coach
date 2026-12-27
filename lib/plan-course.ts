/**
 * The link between a plan and the tools that read it. Pure: the page, the routes and the packing tool share it.
 */
import type { RaceFacts } from '@/lib/packing';

/** The id of a course that the course maker made (app/api/course/route.ts). */
export const COURSE_ID_RE = /^u-[a-f0-9]{10}$/;
/** A race of the shared list: the slug of an uploaded race, or the id of an added course. */
export const RACE_REF_RE = /^(u-[a-f0-9]{10}|[a-z0-9]{2,40})$/;

/** One race of the list, as the page shows it. */
export interface RaceListItem {
  ref: string;
  name: string;
  /** "50 mi · Kettle Moraine, WI" */
  detail: string;
  /** site: uploaded by the site. added: made by a person with the course maker. */
  kind: 'site' | 'added';
  /** The caller added this race. */
  mine?: boolean;
  /** The length of the race in miles, when it is known. */
  miles?: number;
}

/** Words that many race names share: they do not tell two races apart. */
const COMMON = new Set(['the', 'trail', 'trails', 'run', 'race', 'ultra', 'endurance', 'mile', 'miles', 'miler', 'mi', 'km', 'marathon', 'of', 'and', 'at']);

function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    // A metric length stays one word ("50k"), so a 50K is not the 50 mile race of the same event.
    .replace(/(\d)\s*(k|km)\b/g, '$1k ')
    .replace(/(\d)\s*(mi|miles?|miler)\b/g, '$1 ')
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !COMMON.has(t));
}

/**
 * The race of the list that a typed race name most likely means, or null. "Ice Age 50" gives "Ice Age Trail 50".
 * A match needs every word of the shorter name in the other name, with two words or more, so "50" alone is no match.
 * `miles`: the length of the plan's race. A race of the list with a length more than 15% away is not offered.
 */
export function matchRace(name: string | undefined, races: RaceListItem[], miles?: number): RaceListItem | null {
  const want = nameTokens(name ?? '');
  if (want.length < 2) return null;
  let best: RaceListItem | null = null;
  let bestScore = 0;
  for (const race of races) {
    if (miles && race.miles && Math.abs(race.miles - miles) / miles > 0.15) continue;
    const have = nameTokens(race.name);
    const [short, long] = want.length <= have.length ? [want, have] : [have, want];
    if (short.length < 2 || !short.every((t) => long.includes(t))) continue;
    const score = short.length / long.length;
    // With the same score, a race of the site comes before a race that a runner added.
    if (score > bestScore || (score === bestScore && best?.kind === 'added' && race.kind === 'site')) {
      best = race;
      bestScore = score;
    }
  }
  return best;
}

/** Miles of the plan distances. */
const DISTANCE_MILES: Record<string, number> = { '5K': 3.1, '10K': 6.2, 'Half Marathon': 13.1, Marathon: 26.2, '50K': 31.1, '50 Mile': 50, '100K': 62.1, '100 Mile': 100 };

/** The race length of a plan in miles: the length that the athlete typed for an ultra, else the length of the plan distance. */
export function planRaceMiles(plan: { distance?: string; additionalInfo?: string }): number | undefined {
  const typed = /The race is (\d+(?:\.\d+)?) miles long\./.exec(plan.additionalInfo ?? '');
  const miles = typed ? Number(typed[1]) : NaN;
  if (Number.isFinite(miles) && miles > 26.2 && miles <= 250) return miles;
  return plan.distance ? DISTANCE_MILES[plan.distance] : undefined;
}

/** "HH:MM" as hours. The limit of a race is a clock time, with 24 or more hours for a later day. NaN for other text. */
function clock(value: unknown): number {
  const m = /^(\d{1,3}):(\d{2})$/.exec(String(value ?? '').trim());
  return m ? Number(m[1]) + Number(m[2]) / 60 : NaN;
}

function limitHours(start: unknown, limit: unknown): number {
  const begin = clock(start);
  const end = clock(limit);
  if (!Number.isFinite(end)) return 0;
  const span = end - (Number.isFinite(begin) ? begin : 6);
  return span > 0 ? Math.round(span * 10) / 10 : 0;
}

/** The facts of a course record or a course file that the packing list needs. null when the record has no stops. */
export function courseFacts(slug: string, race: Record<string, unknown> | null | undefined): RaceFacts | null {
  if (!race || typeof race !== 'object') return null;
  const units = (race.units ?? {}) as { dist?: unknown; elev?: unknown };
  const toMiles = units.dist === 'km' ? 0.621371 : 1;
  const toFeet = units.elev === 'm' ? 3.28084 : 1;
  const stops = (Array.isArray(race.stops) ? race.stops : []) as Record<string, unknown>[];
  if (stops.length < 2) return null;
  const distance = Math.round(Number(race.distance) * toMiles * 10) / 10;
  if (!Number.isFinite(distance) || distance <= 0) return null;
  return {
    slug,
    name: String(race.name ?? 'Your race').slice(0, 120),
    location: String(race.location ?? '').slice(0, 120),
    distance,
    climb: Math.round(Number(race.climb ?? 0) * toFeet) || 0,
    start: /^\d{1,2}:\d{2}$/.test(String(race.start ?? '')) ? String(race.start) : '06:00',
    // The hours from the start to the time when the finish closes. 0 when the course gives no limit.
    limitHours: limitHours(race.start, race.limit),
    lat: Number(stops[0]?.lat),
    lon: Number(stops[0]?.lon),
    stops: stops.map((stop) => ({
      name: String(stop.name ?? '').slice(0, 80),
      dist: Math.round(Number(stop.dist) * toMiles * 10) / 10,
      ...(stop.dropBag ? { dropBag: Number(stop.dropBag) } : {}),
      ...(stop.crew ? { crew: String(stop.crew).slice(0, 80) } : {}),
    })),
  };
}
