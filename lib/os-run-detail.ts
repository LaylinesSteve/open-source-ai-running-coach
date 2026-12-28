/**
 * Numbers from the Strava streams of single runs: heart rate drift, time in zones, mile splits.
 *
 * analyzeStreams is pure. loadRunDetails reads the log of the current actor, asks Strava for the streams of a few
 * runs that are not read yet, and keeps the results in one Redis value.
 */
import 'server-only';
import { osKey } from '@/lib/os-actor';
import { loadLogEntries } from '@/lib/os-data';
import { ownerThreshold } from '@/lib/os-load';
import { ownerStravaToken } from '@/lib/os-strava';
import {
  DRIFT_MIN_MINUTES,
  RUN_DETAIL_DAYS,
  ZONE_TOPS,
  type OsRunDetail,
  type OsRunDetails,
  type RunSplit,
} from '@/lib/os-trends-types';
import type { TrainingEntry } from '@/lib/os-types';
import { countAttempt, deleteKeys, getJson, setJson } from '@/lib/store';
import { addDaysYmd } from '@/lib/training-log';

const STRAVA_API = 'https://www.strava.com/api/v3';
const STREAM_KEYS = 'time,distance,heartrate,velocity_smooth,altitude,moving';
const STREAM_TIMEOUT_MS = 10_000;

const METRES_PER_MILE = 1609.344;
const FEET_PER_METRE = 3.28084;
/** Below this speed (m/s) a sample is a stop, when Strava gave no moving stream. */
const STOPPED_SPEED = 0.5;
/** A step between two samples longer than this is a gap in the recording, not one sample. */
const GAP_SEC = 10;
/** The first minutes of a run are the warm-up: the drift number does not use them. */
const WARMUP_SEC = 10 * 60;
/** A last part of a mile shorter than this gives no split: its pace is noise. */
const MIN_LAST_SPLIT_MI = 0.05;
/** Each half of the drift needs heart rate for this share of its time. */
const MIN_HR_SHARE = 0.5;

const STORE_KEY = 'os:run-detail';
const STORE_TTL_SEC = 365 * 24 * 60 * 60;
const LOCK_KEY = 'os-run-detail-lock';
const LOCK_SEC = 90;
/** How long a call waits when another call reads the same runs. */
const LOCKED_WAIT_MS = 2000;
const MAX_RUNS = 40;
const FETCH_PER_CALL = 4;
/** After this many failed stream requests a run is stored as empty, so it does not block the page. */
const MAX_FAILS = 3;
/** The width of one heart rate bucket of the stored record, in beats per minute. */
const HR_BUCKET = 5;
/** A held run is read again when the log differs from the stored totals by more than this. */
const EDIT_MI = 0.05;
const EDIT_SEC = 30;

/** The Strava streams of one activity, in Strava units: seconds, metres, m/s, metres. */
export type RunStreams = {
  time: number[];
  distance?: number[];
  heartrate?: number[];
  velocity?: number[];
  altitude?: number[];
  moving?: boolean[];
};

export type StreamsResult = { status: 'ok'; streams: RunStreams } | { status: 'none' | 'denied' | 'limit' | 'error' };

/** One step between two samples that counts as moving time. */
type Step = {
  /** Seconds. */
  dt: number;
  /** Metres. NaN when the run has no distance and no speed. */
  dd: number;
  /** Beats per minute. NaN when the watch gave none for this step. */
  hr: number;
};

function num(list: number[] | undefined, i: number): number {
  const v = list?.[i];
  return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** The average speed per heartbeat of a part of the run, from the steps that have a heart rate. */
function efficiency(steps: Step[]): number | null {
  let all = 0;
  let sec = 0;
  let metres = 0;
  let beats = 0;
  for (const s of steps) {
    all += s.dt;
    if (!(s.hr > 0) || !Number.isFinite(s.dd)) continue;
    sec += s.dt;
    metres += s.dd;
    beats += s.hr * s.dt;
  }
  if (!(sec > 0) || sec < all * MIN_HR_SHARE || !(metres > 0)) return null;
  return metres / sec / (beats / sec);
}

/** Cuts the steps at `at` seconds of moving time. The step on the cut goes to the two sides in parts. */
function cutAt(steps: Step[], at: number): [Step[], Step[]] {
  const head: Step[] = [];
  const tail: Step[] = [];
  let done = 0;
  for (const s of steps) {
    const room = at - done;
    if (room <= 0) tail.push(s);
    else if (s.dt <= room) head.push(s);
    else {
      const share = room / s.dt;
      head.push({ dt: room, dd: s.dd * share, hr: s.hr });
      tail.push({ dt: s.dt - room, dd: s.dd * (1 - share), hr: s.hr });
    }
    done += s.dt;
  }
  return [head, tail];
}

/** Moving seconds per heart rate bucket. The key is the lowest heart rate of the bucket. */
export type HrSeconds = Record<string, number>;

/** What analyzeStreams gives. hrSec stays in the store: the zones of the answer come from it. */
export type RunAnalysis = Pick<OsRunDetail, 'drift' | 'zones' | 'splits'> & { hrSec?: HrSeconds };

/** The zone (0 to 4) of a heart rate for a threshold heart rate. */
function zoneOf(hr: number, thresholdHr: number): number {
  const z = ZONE_TOPS.findIndex((top) => hr <= top * thresholdHr);
  return z < 0 ? ZONE_TOPS.length : z;
}

function validThreshold(thresholdHr: number | undefined): thresholdHr is number {
  return typeof thresholdHr === 'number' && Number.isFinite(thresholdHr) && thresholdHr > 0;
}

/**
 * Seconds in zones 1 to 5 from the stored buckets and a threshold heart rate. Pure.
 * A bucket that crosses the top of a zone gives each of its heart rate values an equal share of its seconds.
 * undefined when there is no threshold or no time with a heart rate.
 */
export function zonesFromBuckets(hrSec: HrSeconds | undefined, thresholdHr: number | undefined): OsRunDetail['zones'] {
  if (!hrSec || typeof hrSec !== 'object' || !validThreshold(thresholdHr)) return undefined;
  const zones: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  let any = false;
  for (const [key, sec] of Object.entries(hrSec)) {
    const floor = Number(key);
    if (!Number.isFinite(floor) || !(sec > 0)) continue;
    any = true;
    for (let hr = floor; hr < floor + HR_BUCKET; hr++) zones[zoneOf(hr, thresholdHr)] += sec / HR_BUCKET;
  }
  if (!any) return undefined;
  return zones.map((sec) => Math.round(sec)) as [number, number, number, number, number];
}

/**
 * The drift, the zones and the splits of one run. Pure, and it does not throw on short, empty or broken streams.
 * Streams of different lengths are read to the end of the shortest. A heart rate of 0 is no heart rate.
 * hrSec does not use the threshold, so the zones can be made again when the threshold changes.
 */
export function analyzeStreams(streams: RunStreams, thresholdHr: number | undefined): RunAnalysis {
  const time = Array.isArray(streams?.time) ? streams.time : [];
  const pick = <T,>(list: T[] | undefined): T[] | undefined => (Array.isArray(list) && list.length ? list : undefined);
  const distance = pick(streams?.distance);
  const heartrate = pick(streams?.heartrate);
  const velocity = pick(streams?.velocity);
  const altitude = pick(streams?.altitude);
  const moving = pick(streams?.moving);
  const n = Math.min(time.length, ...[distance, heartrate, velocity, altitude, moving].map((l) => l?.length ?? Infinity));

  const steps: Step[] = [];
  let movingSec = 0;
  let hasHr = false;

  // The split that is open now.
  const splits: RunSplit[] = [];
  let mile = 1;
  let cur = { metres: 0, sec: 0, beats: 0, hrSec: 0, elev: 0, hasElev: false };
  const closeSplit = (mi: number) => {
    // A mile with no moving time has no pace.
    if (cur.sec > 0) {
      // The pace uses the exact distance: a short last part must not get its pace from a rounded number.
      const split: RunSplit = { mile, mi, pace: Math.round(cur.sec / (cur.metres / METRES_PER_MILE || mi)) };
      if (cur.hrSec > 0) split.hr = Math.round(cur.beats / cur.hrSec);
      if (cur.hasElev) split.elevFt = Math.round(cur.elev * FEET_PER_METRE);
      splits.push(split);
    }
    mile++;
    cur = { metres: 0, sec: 0, beats: 0, hrSec: 0, elev: 0, hasElev: false };
  };

  for (let i = 1; i < n; i++) {
    const dt = num(time, i) - num(time, i - 1);
    if (!(dt > 0)) continue;
    const dRaw = num(distance, i) - num(distance, i - 1);
    const dMeasured = Number.isFinite(dRaw) ? Math.max(0, dRaw) : NaN;
    const v = num(velocity, i);

    let isMoving: boolean;
    if (moving) isMoving = moving[i] === true;
    else if (Number.isFinite(v)) isMoving = v >= STOPPED_SPEED;
    else if (Number.isFinite(dMeasured)) isMoving = dMeasured / dt >= STOPPED_SPEED;
    else isMoving = true;
    // A pause of the watch shows as one long step with almost no distance.
    if (!moving && isMoving && dt > GAP_SEC) {
      if (Number.isFinite(dMeasured)) isMoving = dMeasured / dt >= STOPPED_SPEED;
      else isMoving = false;
    }

    const hrNow = num(heartrate, i);
    const hrBefore = num(heartrate, i - 1);
    const hr = hrNow > 0 ? hrNow : hrBefore > 0 ? hrBefore : NaN;
    const dAlt = num(altitude, i) - num(altitude, i - 1);

    if (isMoving) {
      movingSec += dt;
      if (hr > 0) hasHr = true;
      const dd = distance ? dMeasured : Number.isFinite(v) ? v * dt : NaN;
      steps.push({ dt, dd, hr });
    }

    // Splits: the distance of a stop counts (the mile marks match the watch), its time does not.
    if (!distance || !Number.isFinite(dMeasured)) continue;
    let left = dMeasured;
    const sec = isMoving ? dt : 0;
    const elev = Number.isFinite(dAlt) ? dAlt : 0;
    const add = (share: number, metres: number) => {
      cur.metres += metres;
      cur.sec += sec * share;
      if (hr > 0 && sec > 0) {
        cur.beats += hr * sec * share;
        cur.hrSec += sec * share;
      }
      if (Number.isFinite(dAlt)) {
        cur.elev += elev * share;
        cur.hasElev = true;
      }
    };
    while (dMeasured > 0 && cur.metres + left >= METRES_PER_MILE) {
      const part = METRES_PER_MILE - cur.metres;
      add(part / dMeasured, part);
      left -= part;
      closeSplit(1);
    }
    add(dMeasured > 0 ? left / dMeasured : 1, left);
  }
  if (distance) {
    const lastMi = Math.round((cur.metres / METRES_PER_MILE) * 100) / 100;
    if (lastMi >= MIN_LAST_SPLIT_MI) closeSplit(Math.min(lastMi, 1));
  }

  const out: RunAnalysis = {};
  if (distance && splits.length) out.splits = splits;

  if (hasHr) {
    const buckets = new Map<number, number>();
    for (const s of steps) {
      if (!(s.hr > 0)) continue;
      const floor = Math.floor(s.hr / HR_BUCKET) * HR_BUCKET;
      buckets.set(floor, (buckets.get(floor) ?? 0) + s.dt);
    }
    const hrSec: HrSeconds = {};
    for (const floor of [...buckets.keys()].sort((a, b) => a - b)) {
      const sec = Math.round(buckets.get(floor)!);
      if (sec > 0) hrSec[String(floor)] = sec;
    }
    if (Object.keys(hrSec).length) out.hrSec = hrSec;
  }

  if (hasHr && validThreshold(thresholdHr)) {
    const zones: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    for (const s of steps) {
      if (s.hr > 0) zones[zoneOf(s.hr, thresholdHr)] += s.dt;
    }
    out.zones = zones.map((sec) => Math.round(sec)) as [number, number, number, number, number];
  }

  if (hasHr && movingSec >= DRIFT_MIN_MINUTES * 60) {
    const [, rest] = cutAt(steps, WARMUP_SEC);
    const restSec = rest.reduce((sum, s) => sum + s.dt, 0);
    const [first, second] = cutAt(rest, restSec / 2);
    const a = efficiency(first);
    const b = efficiency(second);
    if (a !== null && b !== null) out.drift = round1(((a - b) / a) * 100);
  }
  return out;
}

function streamData<T>(body: unknown, key: string, ok: (v: unknown) => boolean, empty: T): T[] | undefined {
  const data = (body as Record<string, { data?: unknown } | undefined> | null)?.[key]?.data;
  if (!Array.isArray(data) || !data.length) return undefined;
  // A hole in a stream stays in its place, so the samples of all streams keep the same index.
  return data.map((v) => (ok(v) ? (v as T) : empty));
}

/** The streams of one activity. 'none': Strava has no stream for it. Never throws. */
export async function fetchStravaStreams(token: string, activityId: number): Promise<StreamsResult> {
  try {
    const res = await fetch(`${STRAVA_API}/activities/${activityId}/streams?keys=${STREAM_KEYS}&key_by_type=true`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(STREAM_TIMEOUT_MS),
    });
    if (res.status === 404) return { status: 'none' };
    if (res.status === 401 || res.status === 403) return { status: 'denied' };
    if (res.status === 429) return { status: 'limit' };
    if (!res.ok) return { status: 'error' };
    const body: unknown = await res.json();
    if (!body || typeof body !== 'object') return { status: 'error' };
    const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    const time = streamData<number>(body, 'time', isNum, NaN);
    if (!time) return { status: 'none' };
    return {
      status: 'ok',
      streams: {
        time,
        distance: streamData<number>(body, 'distance', isNum, NaN),
        heartrate: streamData<number>(body, 'heartrate', isNum, 0),
        velocity: streamData<number>(body, 'velocity_smooth', isNum, NaN),
        altitude: streamData<number>(body, 'altitude', isNum, NaN),
        moving: streamData<boolean>(body, 'moving', (v) => typeof v === 'boolean', false),
      },
    };
  } catch {
    // A timeout, a network fault or a body that is not JSON.
    return { status: 'error' };
  }
}

export type Wanted = { id: string; activityId: number; date: string; title: string; mi: number; sec: number };

function movingSecOf(e: TrainingEntry): number {
  return e.strava?.movingSec ?? e.durationSec ?? 0;
}

/** The runs that the cards show, newest first: each long run, and the newest run of any length. */
function wantedRuns(entries: TrainingEntry[]): Wanted[] {
  const runs = entries
    .filter((e) => e.kind === 'run' && !!e.strava && !e.strava.manual && Number.isFinite(e.strava.id))
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (Date.parse(b.startAt ?? b.strava!.startAt) || 0) - (Date.parse(a.startAt ?? a.strava!.startAt) || 0)
    );
  const seen = new Set<string>();
  const out: Wanted[] = [];
  runs.forEach((e, i) => {
    if (i > 0 && movingSecOf(e) < DRIFT_MIN_MINUTES * 60) return;
    if (seen.has(e.id) || out.length >= MAX_RUNS) return;
    seen.add(e.id);
    out.push({
      id: e.id,
      activityId: e.strava!.id,
      date: e.date,
      title: e.title,
      mi: e.distanceMi ?? e.strava!.distanceMi ?? 0,
      sec: Math.round(movingSecOf(e)),
    });
  });
  return out;
}

/**
 * One run in the store. hrSec, fails and unread do not go to the page.
 * mi and sec are the totals of the log at the time of the read.
 */
export type StoredRun = OsRunDetail & {
  hrSec?: HrSeconds;
  /** Stream requests for this run that failed, one after the other. */
  fails?: number;
  /** True for a record that only counts failures: the run has no numbers yet. */
  unread?: boolean;
};

export type Stored = Record<string, StoredRun>;

async function readStored(): Promise<Stored> {
  const value = await getJson<Stored>(osKey(STORE_KEY));
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** True when the log has other totals than the stored run: the activity was edited on Strava. */
function isEdited(w: Wanted, held: StoredRun): boolean {
  return !held.empty && (Math.abs(w.mi - held.mi) > EDIT_MI || Math.abs(w.sec - held.sec) > EDIT_SEC);
}

/** The runs to read from Strava: not read yet, or edited after the read. Runs with failed requests are last. */
export function missingRuns(wanted: Wanted[], stored: Stored): Wanted[] {
  const missing = wanted.filter((w) => {
    const held = stored[w.id];
    return !held || held.unread === true || isEdited(w, held);
  });
  const fails = (w: Wanted) => stored[w.id]?.fails ?? 0;
  // The sort is stable: runs with the same number of failures stay newest first.
  return missing.sort((a, b) => fails(a) - fails(b));
}

/** The stored record of a run after a stream request that failed. */
export function afterFail(w: Wanted, held: StoredRun | undefined): StoredRun {
  const base = { id: w.id, date: w.date, title: w.title, mi: w.mi, sec: w.sec };
  const fails = (held?.fails ?? 0) + 1;
  const hasNumbers = !!held && !held.unread;
  if (fails < MAX_FAILS) return hasNumbers ? { ...held, fails } : { ...base, unread: true, fails };
  // Strava does not give this run: stop the requests. An edited run keeps its old numbers with the new totals.
  if (!hasNumbers) return { ...base, empty: true };
  const { fails: _fails, ...kept } = held;
  return { ...kept, mi: w.mi, sec: w.sec };
}

export function answer(wanted: Wanted[], stored: Stored, thresholdHr: number | undefined, stopped?: OsRunDetails['stopped']): OsRunDetails {
  const runs: OsRunDetail[] = [];
  for (const w of wanted) {
    const held = stored[w.id];
    // A record that only counts failures is not a read run.
    if (!held || held.unread) continue;
    const { hrSec, fails: _fails, unread: _unread, ...kept } = held;
    // The log is the source of the title and the totals: an edit on Strava shows here after the next sync.
    const run: OsRunDetail = { ...kept, id: w.id, date: w.date, title: w.title, mi: w.mi, sec: w.sec };
    if (hrSec) {
      // All runs use the threshold of today. A run stored before hrSec keeps its stored zones.
      const zones = zonesFromBuckets(hrSec, thresholdHr);
      if (zones) run.zones = zones;
      else delete run.zones;
    }
    runs.push(run);
  }
  // An edited run is in `runs` with its old numbers and in `pending` until it is read again.
  const pending = missingRuns(wanted, stored).length;
  const out: OsRunDetails = { runs, pending };
  if (stopped && pending > 0) out.stopped = stopped;
  if (thresholdHr !== undefined) out.thresholdHr = thresholdHr;
  return out;
}

export type RunDetailOptions = {
  maxFetch?: number;
  /** Asked one time, and only when the call is about to read runs from Strava. false: the call reads none ('limit'). */
  allowFetch?: () => Promise<boolean>;
};

/**
 * The run details of the current actor. Each call reads the streams of at most `maxFetch` runs from Strava;
 * the page calls again while `pending` is above 0 and `stopped` is not set.
 * maxFetch 0 reads the store only; `stopped` is then 'limit' when runs are pending.
 * Throws only when the log or the store cannot be read.
 */
export async function loadRunDetails(today: string, options: RunDetailOptions = {}): Promise<OsRunDetails> {
  const maxFetch = Math.max(0, Math.min(FETCH_PER_CALL, options.maxFetch ?? FETCH_PER_CALL));
  const from = addDaysYmd(today, -(RUN_DETAIL_DAYS - 1));
  const [entries, threshold] = await Promise.all([loadLogEntries(from, today), ownerThreshold()]);
  const thresholdHr = threshold.thresholdHr;
  const wanted = wantedRuns(entries);
  const wantedIds = new Set(wanted.map((w) => w.id));

  const before = await readStored();
  const hasOld = (stored: Stored) => Object.keys(stored).some((id) => !wantedIds.has(id));
  if (!missingRuns(wanted, before).length && !hasOld(before)) return answer(wanted, before, thresholdHr);
  if (maxFetch === 0) return answer(wanted, before, thresholdHr, 'limit');

  // One call at a time reads and writes the store, so two calls do not ask Strava for the same runs.
  const lockKey = osKey(LOCK_KEY);
  // False only when another call has the lock. A throw of the lock count releases the lock too.
  let release = true;
  try {
    if ((await countAttempt(lockKey, LOCK_SEC)) > 1) {
      release = false;
      await new Promise((resolve) => setTimeout(resolve, LOCKED_WAIT_MS));
      return { ...answer(wanted, await readStored(), thresholdHr), busy: true };
    }
    const all = await readStored();
    const stored: Stored = {};
    for (const id of Object.keys(all)) if (wantedIds.has(id)) stored[id] = all[id];
    let changed = Object.keys(stored).length !== Object.keys(all).length;
    let stopped: OsRunDetails['stopped'];

    const missing = missingRuns(wanted, stored).slice(0, maxFetch);
    if (missing.length && options.allowFetch && !(await options.allowFetch())) {
      stopped = 'limit';
    } else if (missing.length) {
      let token: string | null = null;
      try {
        token = (await ownerStravaToken())?.token ?? null;
        if (!token) stopped = 'no-strava';
      } catch {
        // A connection exists, but Strava gave no token.
        stopped = 'error';
      }
      if (token) {
        let read = 0;
        let failed = 0;
        for (const w of missing) {
          const result = await fetchStravaStreams(token, w.activityId);
          // Strava refuses all requests now: the next run gets the same answer.
          if (result.status === 'denied' || result.status === 'limit') {
            stopped = result.status;
            break;
          }
          changed = true;
          if (result.status === 'error') {
            // One run that fails does not block the runs after it.
            stored[w.id] = afterFail(w, stored[w.id]);
            failed++;
            continue;
          }
          const base = { id: w.id, date: w.date, title: w.title, mi: w.mi, sec: w.sec };
          // 'none' is stored too, so the run is not asked again.
          stored[w.id] = result.status === 'ok' ? { ...base, ...analyzeStreams(result.streams, thresholdHr) } : { ...base, empty: true };
          read++;
        }
        if (!stopped && read === 0 && failed > 0) stopped = 'error';
      }
    }
    if (changed) await setJson(osKey(STORE_KEY), stored, STORE_TTL_SEC);
    return answer(wanted, stored, thresholdHr, stopped);
  } finally {
    if (release) await deleteKeys(lockKey).catch(() => {});
  }
}
