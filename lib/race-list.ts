import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import RACES from '@/public/course/races/index.json';
import type { OsActor } from '@/lib/os-actor';
import type { RaceFacts } from '@/lib/packing';
import { COURSE_ID_RE, courseFacts, type RaceListItem } from '@/lib/plan-course';
import { getCourse, getJson, setJson } from '@/lib/store';

/**
 * The list of races that the tools share. A plan points to one race of the list (PlanRecord.raceRef), and the
 * 3D view, the packing list and the plan read that race.
 *
 * Two kinds of race:
 * - an uploaded race of the site: a file in public/course/races, by its slug;
 * - an added race: a 'course:<id>' record that the course maker made, with an entry in the 'race-list' record.
 *
 * An added race is read by AI from the pages that a person gave, so it can have errors. Every person sees it in the
 * list at once, with the mark "added by a runner" (kind 'added').
 */

const LIST_KEY = 'race-list';
const LIST_MAX = 500;
const LIST_TTL_SEC = 10 * 365 * 24 * 60 * 60;

/** One added race in the stored list. */
interface AddedRace {
  id: string;
  name: string;
  detail: string;
  /** A user id, or 'owner'. */
  addedBy: string;
  addedAt: string;
}

const BUILT_IN: RaceListItem[] = (RACES as { slug: string; name: string; detail?: string }[]).map((r) => ({
  ref: r.slug,
  name: r.name,
  detail: r.detail ?? '',
  kind: 'site' as const,
}));

function who(actor: OsActor): string {
  return actor.kind === 'owner' ? 'owner' : actor.userId;
}

async function added(): Promise<AddedRace[]> {
  const list = await getJson<AddedRace[]>(LIST_KEY);
  return Array.isArray(list) ? list.filter((r) => r && COURSE_ID_RE.test(r.id) && typeof r.name === 'string') : [];
}

/** The races that the caller can pick: the uploaded races, then the races that people added. */
export async function listRaces(actor: OsActor): Promise<RaceListItem[]> {
  const me = who(actor);
  const more = await added().catch(() => []);
  return [...BUILT_IN, ...more.map((r) => ({ ref: r.id, name: r.name, detail: r.detail, kind: 'added' as const, ...(r.addedBy === me ? { mine: true } : {}) }))];
}

/** true when `ref` is a race that the caller can pick. */
export async function canUseRace(actor: OsActor, ref: string): Promise<boolean> {
  return (await listRaces(actor)).some((r) => r.ref === ref);
}

/** Adds a course of the course maker to the list. Every person sees it at once. */
export async function addRace(actor: OsActor, courseId: string): Promise<RaceListItem | null> {
  if (!COURSE_ID_RE.test(courseId)) return null;
  const facts = courseFacts(courseId, await getCourse(courseId));
  if (!facts) return null;
  const list = await added();
  const old = list.find((r) => r.id === courseId);
  const me = who(actor);
  // A course in the list keeps the person who added it.
  const entry: AddedRace = old ?? {
    id: courseId,
    name: facts.name.slice(0, 120),
    detail: [`${Math.round(facts.distance)} mi`, facts.location].filter(Boolean).join(' · ').slice(0, 120),
    addedBy: me,
    addedAt: new Date().toISOString(),
  };
  if (!old) await setJson(LIST_KEY, [entry, ...list].slice(0, LIST_MAX), LIST_TTL_SEC);
  return { ref: entry.id, name: entry.name, detail: entry.detail, kind: 'added', ...(entry.addedBy === me ? { mine: true } : {}) };
}

/** The facts of a race of the list, for the packing tool: the aid stations, the climb, the start and the limit. */
export async function raceFactsOf(ref: string): Promise<RaceFacts | null> {
  try {
    if (COURSE_ID_RE.test(ref)) return courseFacts(ref, await getCourse(ref));
    if (!BUILT_IN.some((r) => r.ref === ref)) return null;
    const file = path.join(process.cwd(), 'public', 'course', 'races', `${ref}.json`);
    return courseFacts(ref, JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return null;
  }
}

/** The uploaded races, for a page with no caller (the packing tool). */
export function siteRaces(): RaceListItem[] {
  return BUILT_IN;
}
