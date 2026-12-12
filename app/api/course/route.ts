import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { countAttempt, hasStore, setCourse } from '@/lib/store';
import { geminiGenerate, GeminiLimitError, visitorKey } from '@/lib/gemini';
import { buildMap } from '@/lib/course/map.mjs';
import {
  check,
  extractAnswer,
  extractRequest,
  loadUrl,
  merge,
  normalise,
  sourcePart,
  sourceType,
  waypointPart,
} from '@/lib/course/sources.mjs';

/** The map build and the AI call both wait on other servers. */
export const maxDuration = 60;

/** Each page costs one AI call and some storage, so one visitor can make a few in a day. */
const MAX_PER_DAY = 5;
const DAY_SEC = 60 * 60 * 24;
const MAX_GPX_BYTES = 4 * 1024 * 1024;
const MAX_FILE_BYTES = 4 * 1024 * 1024; // all source files together
const MAX_URLS = 4;
const MAX_FILES = 3;
const MAX_NOTES = 20_000;

/** The fields of the race data that this route reads. The full format is in public/course/README.md. */
type CourseData = Record<string, unknown> & {
  name: string;
  climb?: number | null;
  units?: { dist?: string; elev?: string };
  stops: Record<string, unknown>[];
};

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/**
 * Make a 3D course page from a GPX file and the race sources.
 * The GPX file gives the map. The AI reads the sources for the race basics and the aid stations.
 */
export async function POST(request: NextRequest) {
  if (!process.env.GEMINI_API_KEY) return bad('The course maker is not configured (missing GEMINI_API_KEY).', 503);
  if (!hasStore()) return bad('The course maker is not configured (no storage).', 503);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return bad('The form did not arrive. The files may be too large.');
  }

  const gpx = form.get('gpx');
  if (!(gpx instanceof File) || !gpx.size) return bad('Add the GPX file of the course.');
  if (gpx.size > MAX_GPX_BYTES) return bad('The GPX file is larger than 4 MB.');

  const urls = String(form.get('urls') ?? '').split(/\s+/).filter(Boolean);
  if (urls.length > MAX_URLS) return bad(`Give ${MAX_URLS} links at most.`);
  if (urls.some((u) => !/^https?:\/\//i.test(u))) return bad('Each link must start with http:// or https://.');

  const files = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_FILES) return bad(`Add ${MAX_FILES} files at most.`);
  if (files.reduce((n, f) => n + f.size, 0) > MAX_FILE_BYTES) return bad('The files are larger than 4 MB together.');

  const notes = String(form.get('notes') ?? '').trim();
  if (notes.length > MAX_NOTES) return bad('The pasted text is too long.');
  if (!urls.length && !files.length && !notes) {
    return bad('Add a link, a file or some text with the aid stations of the race.');
  }

  const hint = String(form.get('race') ?? '').trim().slice(0, 120);
  const waterText = String(form.get('water') ?? '').trim();
  const water = waterText ? Number(waterText) : null;
  if (water != null && !Number.isFinite(water)) return bad('The water level must be a number of metres.');

  const visitor = (await visitorKey()) ?? 'unknown';
  if ((await countAttempt(`course-create:${visitor}`, DAY_SEC)) > MAX_PER_DAY) {
    return bad('You have made several course pages today. Try again tomorrow.', 429);
  }

  try {
    const gpxText = await gpx.text();
    const [map, urlParts, fileParts] = await Promise.all([
      buildMap(gpxText, { water, roadsTimeoutMs: 15_000 }),
      // The links come from a visitor, so the server opens public web addresses only.
      Promise.all(urls.map((u) => loadUrl(u, { publicOnly: true, timeoutMs: 15_000 }))),
      Promise.all(files.map(async (f) => sourcePart(f.name, Buffer.from(await f.arrayBuffer()), sourceType(f.name, f.type)))),
    ]);
    const parts = [
      ...urlParts.flat(),
      ...fileParts.flat(),
      ...(notes ? [{ text: `SOURCE: text from the person who makes the page\n<<<\n${notes}\n>>>` }] : []),
      ...waypointPart(map.waypoints),
    ];

    let race;
    try {
      race = normalise(extractAnswer(await geminiGenerate(extractRequest(parts, hint || 'the race of the GPX file'))));
    } catch (e) {
      if (e instanceof GeminiLimitError) return bad(e.message, 429);
      console.error('Course extract failed:', e instanceof Error ? e.message : 'unknown error');
      return bad('The AI could not read the sources. Try again, or give a different source.', 502);
    }
    if (!Array.isArray(race.stops) || race.stops.length < 2) {
      return bad('The AI found no aid stations in the sources. Give a source that lists them.', 422);
    }

    const warnings: string[] = [...check(race), ...map.warnings];
    const id = 'u-' + randomBytes(8).toString('hex').slice(0, 10);
    const { data } = merge({}, race, id, urls) as unknown as { data: CourseData };
    // the track gives the start and the finish their place on the map
    const stops = data.stops;
    const first = map.track[0];
    const last = map.track[map.track.length - 1];
    stops[0] = { ...stops[0], lat: stops[0].lat ?? first[0], lon: stops[0].lon ?? first[1] };
    stops[stops.length - 1] = {
      ...stops[stops.length - 1],
      lat: stops[stops.length - 1].lat ?? last[0],
      lon: stops[stops.length - 1].lon ?? last[1],
    };
    const climbFromTrack = data.climb == null;
    if (climbFromTrack) {
      data.climb = Math.round(map.climbM * (data.units?.elev === 'm' ? 1 : 3.28084));
    }

    const course = {
      ...data,
      credits:
        'A visitor made this page from a GPX file and the sources below, and AI read the sources. It can have errors. ' +
        (climbFromTrack ? 'The total climb is measured from the GPX file. ' : '') +
        'Terrain from public elevation tiles; relief is exaggerated.',
      terrain: map.terrain,
      track: map.track,
      ...(map.roads ? { roads: map.roads } : {}),
    };
    await setCourse(id, course);

    return NextResponse.json({
      ok: true,
      id,
      url: `/race/${id}`,
      name: data.name,
      stops: stops.length,
      warnings,
      roads: !!map.roads,
    });
  } catch (e) {
    // these messages are about the visitor's own files and links
    return bad(e instanceof Error ? e.message : 'The page could not be made.');
  }
}
