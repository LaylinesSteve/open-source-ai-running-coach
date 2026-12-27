import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import RACES from '@/public/course/races/index.json';
import type { OsActor } from '@/lib/os-actor';
import type { RaceFacts } from '@/lib/packing';
import { COURSE_ID_RE, courseFacts, type RaceListItem } from '@/lib/plan-course';
import { getCourse, getJson, setCourse, setJson } from '@/lib/store';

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

/** "50 mi · Kettle Moraine, WI" gives 50. */
function milesOf(detail: string): number | undefined {
  const m = /(\d+(?:\.\d+)?)\s*mi\b/.exec(detail);
  return m ? Number(m[1]) : undefined;
}

const BUILT_IN: RaceListItem[] = (RACES as { slug: string; name: string; detail?: string }[]).map((r) => ({
  ref: r.slug,
  name: r.name,
  detail: r.detail ?? '',
  kind: 'site' as const,
  ...(milesOf(r.detail ?? '') ? { miles: milesOf(r.detail ?? '') } : {}),
}));

function itemOf(r: AddedRace, me: string): RaceListItem {
  return { ref: r.id, name: r.name, detail: r.detail, kind: 'added', ...(r.addedBy === me ? { mine: true } : {}), ...(milesOf(r.detail) ? { miles: milesOf(r.detail) } : {}) };
}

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
  return [...BUILT_IN, ...more.map((r) => itemOf(r, me))];
}

/** true when `ref` is a race that the caller can pick. An added race must still have its course record. */
export async function canUseRace(actor: OsActor, ref: string): Promise<boolean> {
  if (!(await listRaces(actor)).some((r) => r.ref === ref)) return false;
  return !COURSE_ID_RE.test(ref) || (await raceFactsOf(ref)) !== null;
}

/**
 * The list item of a race that a plan points to. A race that is not in the list any more (the list is full, or an
 * entry was removed) still shows from its course record, so the plan and the tools agree.
 */
export async function raceItem(actor: OsActor, ref: string): Promise<RaceListItem | null> {
  const listed = (await listRaces(actor)).find((r) => r.ref === ref);
  if (listed) return listed;
  if (!COURSE_ID_RE.test(ref)) return null;
  const facts = await raceFactsOf(ref);
  return facts ? { ref, name: facts.name, detail: [`${Math.round(facts.distance)} mi`, facts.location].filter(Boolean).join(' · '), kind: 'added', miles: facts.distance } : null;
}

/** Removes an added race from the list. For the owner of the site. Plans that point to it keep their course. */
export async function removeRace(ref: string): Promise<boolean> {
  if (!COURSE_ID_RE.test(ref)) return false;
  const list = await added();
  const next = list.filter((r) => r.id !== ref);
  if (next.length === list.length) return false;
  await setJson(LIST_KEY, next, LIST_TTL_SEC);
  return true;
}

/** Adds a course of the course maker to the list. Every person sees it at once. */
export async function addRace(actor: OsActor, courseId: string): Promise<RaceListItem | null> {
  if (!COURSE_ID_RE.test(courseId)) return null;
  const course = await getCourse(courseId);
  const facts = courseFacts(courseId, course);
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
  if (!old) {
    // The course record lives as long as its list entry. Without this it ends after one year, and the list would offer a race with no data.
    await setCourse(courseId, course, LIST_TTL_SEC);
    // A person who adds the same race again (a corrected course) replaces their older entry of that name.
    const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const rest = list.filter((r) => !(r.addedBy === me && sameName(r.name, entry.name)));
    await setJson(LIST_KEY, [entry, ...rest].slice(0, LIST_MAX), LIST_TTL_SEC);
    // Two adds at the same moment: the second write can drop the first entry. One more read puts this entry back.
    const check = await added();
    if (!check.some((r) => r.id === entry.id)) await setJson(LIST_KEY, [entry, ...check].slice(0, LIST_MAX), LIST_TTL_SEC);
  }
  return itemOf(entry, me);
}

/** The facts of the uploaded races. The files do not change while the server runs, so each is read one time. */
const siteFacts = new Map<string, Promise<RaceFacts | null>>();
const addedFacts = new Map<string, RaceFacts>();

/** The facts of a race of the list, for the packing tool: the aid stations, the climb, the start and the limit. */
export async function raceFactsOf(ref: string): Promise<RaceFacts | null> {
  try {
    if (COURSE_ID_RE.test(ref)) {
      // A course record does not change after it is made, and it holds the terrain too: its facts are kept.
      const kept = addedFacts.get(ref);
      if (kept) return kept;
      const read = courseFacts(ref, await getCourse(ref));
      if (read) {
        if (addedFacts.size >= 200) addedFacts.clear();
        addedFacts.set(ref, read);
      }
      return read;
    }
    if (!BUILT_IN.some((r) => r.ref === ref)) return null;
    let facts = siteFacts.get(ref);
    if (!facts) {
      const file = path.join(process.cwd(), 'public', 'course', 'races', `${ref}.json`);
      facts = readFile(file, 'utf8').then((text) => courseFacts(ref, JSON.parse(text))).catch(() => null);
      siteFacts.set(ref, facts);
    }
    return await facts;
  } catch {
    return null;
  }
}

/** The uploaded races, for a page with no caller (the packing tool). */
export function siteRaces(): RaceListItem[] {
  return BUILT_IN;
}
