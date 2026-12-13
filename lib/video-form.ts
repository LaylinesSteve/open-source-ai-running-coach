/**
 * Running form from a side-view video, from the body points MediaPipe Pose finds in each frame.
 * Pure math with no browser or server APIs, so it runs in the browser and in tests.
 *
 * The numbers are 2D estimates from one camera. They are good for tracking change over time and
 * spotting big issues, not for lab-grade biomechanics.
 */

/** One MediaPipe landmark: x and y from 0 to 1 across the frame, v = visibility from 0 to 1. */
export type Landmark = { x: number; y: number; v: number };
/** Body points in one frame, or null when no person was found. t is in seconds. */
export type PoseFrame = { t: number; points: Landmark[] | null };

export type VideoCheck = {
  id: string;
  /** When the check was made (ISO). */
  at: string;
  /** The athlete's local day (YYYY-MM-DD). */
  date: string;
  /** Seconds of video analyzed, and foot strikes found in it. */
  seconds: number;
  steps: number;
  /** Steps per minute. */
  cadence?: number;
  /** Degrees from vertical at landing. Positive: the foot lands ahead of the knee. */
  shinAngle?: number;
  /** How far ahead of the hip the foot lands, in % of leg length. */
  overstride?: number;
  /** Knee bend at landing and at its deepest in stance, in degrees (0 = straight). */
  kneeAtLanding?: number;
  kneeInStance?: number;
  /** Degrees the trunk leans forward from vertical. */
  trunkLean?: number;
  /** Up-and-down hip movement per step, in % of leg length. */
  bounce?: number;
  /** Share of frames with a clear pose, 0 to 1. */
  quality: number;
};

export type VideoAnalysis = {
  check: Omit<VideoCheck, 'id' | 'at' | 'date'>;
  /** A typical landing, for the picture on the page. */
  landingTime?: number;
  problems: string[];
};

/** Plain-language explanations and typical ranges, for the page and the AI coach. */
export type VideoMetricKey =
  | 'cadence'
  | 'shinAngle'
  | 'overstride'
  | 'kneeAtLanding'
  | 'kneeInStance'
  | 'trunkLean'
  | 'bounce';

export const VIDEO_METRICS: {
  key: VideoMetricKey;
  label: string;
  unit: string;
  decimals: number;
  typical: string;
}[] = [
  { key: 'cadence', label: 'Cadence', unit: 'spm', decimals: 0, typical: 'most runners 160–185' },
  { key: 'shinAngle', label: 'Shin angle at landing', unit: '°', decimals: 0, typical: 'near vertical, 0–8°' },
  { key: 'overstride', label: 'Foot lands ahead of hip', unit: '% leg', decimals: 0, typical: 'under about 20%' },
  { key: 'kneeAtLanding', label: 'Knee bend at landing', unit: '°', decimals: 0, typical: 'about 15–25°' },
  { key: 'kneeInStance', label: 'Deepest knee bend in stance', unit: '°', decimals: 0, typical: 'about 35–50°' },
  { key: 'trunkLean', label: 'Forward lean', unit: '°', decimals: 0, typical: 'a slight lean, 3–10°' },
  { key: 'bounce', label: 'Hip bounce per step', unit: '% leg', decimals: 1, typical: 'about 6–11%' },
];

// MediaPipe Pose landmark indexes.
const NOSE = 0;
const L_EAR = 7;
const R_EAR = 8;
const SIDES = {
  left: { shoulder: 11, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 },
  right: { shoulder: 12, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 },
} as const;
type Side = keyof typeof SIDES;
/** Hip, knee and ankle, left and right. */
const LEG_PAIRS: [number, number][] = [[23, 24], [25, 26], [27, 28]];

/**
 * From the side, the far leg is partly hidden and the model reports it with low visibility, though
 * its guess is usually close. So the near side of each pair must be clear, and the far side only present.
 */
const MIN_NEAR_VISIBILITY = 0.5;
const MIN_FAR_VISIBILITY = 0.15;
const MIN_STEPS = 4;
/** The shortest clear stretch worth analyzing, and the longest gap of unclear frames inside one. */
const MIN_SECONDS = 5;
const MAX_GAP_FRAMES = 5;
/** A landing: the front foot's reach must swing at least this share of leg length around it. */
const MIN_REACH_SWING = 0.12;

type P = { x: number; y: number };

const median = (values: number[]): number | undefined => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return undefined;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: P, b: P): P => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const deg = (rad: number) => (rad * 180) / Math.PI;

/** Knee bend: 0 when hip, knee and ankle are in a straight line. */
function kneeBend(hip: P, knee: P, ankle: P): number {
  const a = Math.atan2(hip.y - knee.y, hip.x - knee.x);
  const b = Math.atan2(ankle.y - knee.y, ankle.x - knee.x);
  let inner = Math.abs(deg(a - b));
  if (inner > 180) inner = 360 - inner;
  return 180 - inner;
}

/** Moving average over 3 frames, so single-frame jitter doesn't look like a foot strike. */
function smooth(values: number[]): number[] {
  return values.map((value, i) => {
    const window = values.slice(Math.max(0, i - 1), i + 2);
    return window.reduce((sum, v) => sum + v, 0) / window.length;
  });
}

const round = (value: number | undefined, decimals: number) =>
  value === undefined || !Number.isFinite(value) ? undefined : Number(value.toFixed(decimals));

/** Steps per minute from the hip's up-and-down rhythm (one bounce per step), by autocorrelation. */
function cadenceFromBounce(hipY: number[], fps: number): number | undefined {
  const mean = hipY.reduce((s, v) => s + v, 0) / hipY.length;
  const centered = hipY.map((v) => v - mean);
  // Search step times for 120 to 240 steps a minute.
  const minLag = Math.max(2, Math.floor((fps * 60) / 240));
  const maxLag = Math.min(centered.length - 2, Math.ceil((fps * 60) / 120));
  let best = { lag: 0, score: 0 };
  for (let lag = minLag; lag <= maxLag; lag++) {
    let score = 0;
    for (let i = 0; i + lag < centered.length; i++) score += centered[i] * centered[i + lag];
    score /= centered.length - lag;
    if (score > best.score) best = { lag, score };
  }
  if (!best.lag) return undefined;
  // Refine the peak between frames with a parabola.
  const at = (lag: number) => {
    let s = 0;
    for (let i = 0; i + lag < centered.length; i++) s += centered[i] * centered[i + lag];
    return s / (centered.length - lag);
  };
  const [y0, y1, y2] = [at(best.lag - 1), best.score, at(best.lag + 1)];
  const shift = y0 - 2 * y1 + y2 !== 0 ? (0.5 * (y0 - y2)) / (y0 - 2 * y1 + y2) : 0;
  const lag = best.lag + Math.max(-0.5, Math.min(0.5, shift));
  return (60 * fps) / lag;
}

/**
 * Form numbers from a side-view running clip.
 * `aspect` is the video's width divided by its height, because MediaPipe gives x and y as shares of each.
 */
export function analyzeVideoPoses(frames: PoseFrame[], aspect: number): VideoAnalysis {
  const problems: string[] = [];
  type Clear = { t: number; points: Landmark[] };
  const pt = (f: Clear, i: number): P => ({ x: f.points[i].x * aspect, y: f.points[i].y });
  const hipMid = (f: Clear) => mid(pt(f, SIDES.left.hip), pt(f, SIDES.right.hip));
  const legIn = (f: Clear) =>
    median(
      (Object.keys(SIDES) as Side[]).map(
        (s) => dist(pt(f, SIDES[s].hip), pt(f, SIDES[s].knee)) + dist(pt(f, SIDES[s].knee), pt(f, SIDES[s].ankle))
      )
    ) ?? 0;
  const clear = (f: PoseFrame): f is Clear =>
    !!f.points &&
    LEG_PAIRS.every(([a, b]) => {
      const [va, vb] = [f.points![a]?.v ?? 0, f.points![b]?.v ?? 0];
      return Math.max(va, vb) >= MIN_NEAR_VISIBILITY && Math.min(va, vb) >= MIN_FAR_VISIBILITY;
    });

  // Clips often start and end with the runner getting into place, and edited videos can cut
  // between shots. So only the longest stretch where the body is clear and the shot doesn't
  // change is used. A blurred frame or two doesn't end a stretch; a jump in size or place does.
  let best = { from: 0, to: -1 };
  let from = -1;
  let gap = 0;
  let last: Clear | null = null;
  frames.forEach((frame, i) => {
    if (clear(frame)) {
      const cut =
        last !== null &&
        (Math.abs(Math.log(legIn(frame) / (legIn(last) || 1))) > Math.log(1.35) ||
          dist(hipMid(frame), hipMid(last)) > 0.6 * legIn(last));
      if (from < 0 || cut) from = i;
      gap = 0;
      last = frame;
      if (best.to < 0 || frames[i].t - frames[from].t > frames[best.to].t - frames[best.from].t) best = { from, to: i };
    } else if (from >= 0 && ++gap > MAX_GAP_FRAMES) {
      from = -1;
      gap = 0;
      last = null;
    }
  });
  const stretch = best.to >= 0 ? frames.slice(best.from, best.to + 1) : [];
  const usable = stretch.filter(clear);
  const quality = stretch.length ? usable.length / stretch.length : 0;
  const seconds = stretch.length > 1 ? stretch[stretch.length - 1].t - stretch[0].t : 0;
  const empty = { check: { seconds: round(seconds, 1) ?? 0, steps: 0, quality: round(quality, 2) ?? 0 }, problems };

  if (seconds < MIN_SECONDS || usable.length < 20) {
    problems.push(
      `Your whole body, feet included, needs to be clearly in view for at least ${MIN_SECONDS} seconds in a row. Film from the side, or use Start at to skip to the running.`
    );
    return empty;
  }

  const fps = (usable.length - 1) / (usable[usable.length - 1].t - usable[0].t || 1);

  // Which way the runner faces: toes point forward.
  const toeAhead = usable.flatMap((f) =>
    (Object.keys(SIDES) as Side[]).map((s) => pt(f, SIDES[s].toe).x - pt(f, SIDES[s].heel).x)
  );
  let facing = Math.sign(median(toeAhead) ?? 0);
  if (!facing) {
    const noseAhead = usable.map((f) => pt(f, NOSE).x - mid(pt(f, L_EAR), pt(f, R_EAR)).x);
    facing = Math.sign(median(noseAhead) ?? 1) || 1;
  }
  const legLength = median(usable.map(legIn)) ?? 0;
  if (legLength <= 0) return empty;

  const hipY = usable.map((f) => hipMid(f).y);
  const cadence = cadenceFromBounce(smooth(hipY), fps);

  // Landings. A foot is furthest ahead of the hips at the moment it lands, then the ground carries
  // it back. So each peak in the front foot's reach is a landing. This needs no ground line, so it
  // works at a slight angle, and it uses whichever foot is in front, so a left-right mix-up by the
  // pose model can't break it.
  const ahead = (f: Clear, side: Side) => facing * (pt(f, SIDES[side].heel).x - hipMid(f).x);
  const frontSide = (f: Clear): Side => (ahead(f, 'left') >= ahead(f, 'right') ? 'left' : 'right');
  const reach = smooth(usable.map((f) => ahead(f, frontSide(f))));
  const findLandings = (stepFrames: number): number[] => {
    const minGap = Math.max(2, Math.round(0.6 * stepFrames));
    const found: number[] = [];
    for (let i = 1; i < reach.length - 1; i++) {
      if (!(reach[i] >= reach[i - 1] && reach[i] > reach[i + 1])) continue;
      const around = reach.slice(Math.max(0, i - minGap), i + minGap + 1);
      if (reach[i] - Math.min(...around) < MIN_REACH_SWING * legLength) continue;
      const previous = found.at(-1);
      if (previous !== undefined && i - previous < minGap) {
        if (reach[i] > reach[previous]) found[found.length - 1] = i;
      } else {
        found.push(i);
      }
    }
    return found;
  };
  // First pass with a step time from the hip rhythm when it looks like running, then a second
  // pass with the step time the first pass measured, so a wrong hip rhythm can't skew the count.
  const guess = cadence && cadence >= 140 && cadence <= 210 ? (fps * 60) / cadence : fps * 0.36;
  let landings = findLandings(guess);
  const gaps = landings.slice(1).map((index, k) => index - landings[k]);
  const measured = median(gaps);
  if (measured && measured > 2) landings = findLandings(measured);
  const stepFrames = median(landings.slice(1).map((index, k) => index - landings[k])) ?? guess;

  // Smoothing can shift a peak by a frame, so settle each landing on the raw frame of furthest reach nearby.
  const rawReach = usable.map((f) => ahead(f, frontSide(f)));
  for (let k = 0; k < landings.length; k++) {
    const i = landings[k];
    landings[k] = [i - 1, i, i + 1]
      .filter((j) => j >= 0 && j < rawReach.length)
      .reduce((a, b) => (rawReach[b] > rawReach[a] ? b : a));
  }

  if (landings.length < MIN_STEPS) {
    problems.push('Too few foot strikes were found. Use a clip of at least 10 seconds of steady running, filmed from the side.');
    return empty;
  }

  const atLanding = landings.map((index, k) => {
    const f = usable[index];
    const side = frontSide(f);
    const s = SIDES[side];
    const knee = pt(f, s.knee);
    const ankle = pt(f, s.ankle);
    // Follow the landing foot through the first half of the step (stance) by position, not by
    // label, and find the knee's deepest bend.
    const stanceEnd = Math.min(usable.length - 1, index + Math.round(0.5 * ((landings[k + 1] ?? index + stepFrames) - index)));
    let heel = pt(f, s.heel);
    let deepest = kneeBend(pt(f, s.hip), knee, ankle);
    for (let j = index + 1; j <= stanceEnd; j++) {
      const g = usable[j];
      const leg = (Object.keys(SIDES) as Side[]).reduce((a, b) =>
        dist(pt(g, SIDES[a].heel), heel) <= dist(pt(g, SIDES[b].heel), heel) ? a : b
      );
      heel = pt(g, SIDES[leg].heel);
      deepest = Math.max(deepest, kneeBend(pt(g, SIDES[leg].hip), pt(g, SIDES[leg].knee), pt(g, SIDES[leg].ankle)));
    }
    return {
      t: f.t,
      shin: deg(Math.atan2(facing * (ankle.x - knee.x), ankle.y - knee.y)),
      overstride: (ahead(f, side) / legLength) * 100,
      knee: kneeBend(pt(f, s.hip), knee, ankle),
      deepest,
    };
  });

  const lean = median(
    usable.map((f) => {
      const shoulder = mid(pt(f, SIDES.left.shoulder), pt(f, SIDES.right.shoulder));
      const hip = hipMid(f);
      return deg(Math.atan2(facing * (shoulder.x - hip.x), hip.y - shoulder.y));
    })
  );

  const bounces: number[] = [];
  for (let k = 1; k < landings.length; k++) {
    const part = hipY.slice(landings[k - 1], landings[k] + 1);
    bounces.push(((Math.max(...part) - Math.min(...part)) / legLength) * 100);
  }

  const shin = median(atLanding.map((a) => a.shin));
  const typical = shin === undefined ? undefined : [...atLanding].sort((a, b) => Math.abs(a.shin - shin) - Math.abs(b.shin - shin))[0];
  const stepCadence = ((landings.length - 1) / (usable[landings.at(-1)!].t - usable[landings[0]].t)) * 60;

  // The hip rises and falls once a step, so its rhythm cross-checks the foot strike count.
  if (cadence && Math.abs(cadence - stepCadence) / stepCadence > 0.08) {
    problems.push('Your hip movement and your foot strikes give different cadences, so treat these numbers as rough. A steady, side-on clip helps.');
  }
  if (fps < 24) problems.push('The video has few frames a second, so landing numbers are rough.');

  return {
    check: {
      seconds: round(seconds, 1) ?? 0,
      steps: landings.length,
      cadence: round(stepCadence, 0),
      shinAngle: round(shin, 0),
      overstride: round(median(atLanding.map((a) => a.overstride)), 0),
      kneeAtLanding: round(median(atLanding.map((a) => a.knee)), 0),
      kneeInStance: round(median(atLanding.map((a) => a.deepest)), 0),
      trunkLean: round(lean, 0),
      bounce: round(median(bounces), 1),
      quality: round(quality, 2) ?? 0,
    },
    landingTime: typical?.t,
    problems,
  };
}

// ---- Saved checks ----

export const MAX_VIDEO_CHECKS = 30;
const RANGES: Partial<Record<keyof VideoCheck, [number, number]>> = {
  seconds: [0, 600],
  steps: [0, 2000],
  cadence: [60, 300],
  shinAngle: [-60, 60],
  overstride: [-100, 150],
  kneeAtLanding: [0, 120],
  kneeInStance: [0, 150],
  trunkLean: [-45, 45],
  bounce: [0, 60],
  quality: [0, 1],
};

/** A clean copy of a check sent by a browser, or null. */
export function sanitizeVideoCheck(raw: unknown): VideoCheck | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !/^[a-z0-9-]{6,40}$/i.test(r.id)) return null;
  if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
  const check: Record<string, unknown> = { id: r.id, date: r.date, at: new Date().toISOString() };
  for (const [key, [min, max]] of Object.entries(RANGES) as [keyof VideoCheck, [number, number]][]) {
    const value = r[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) check[key] = value;
  }
  if (typeof check.seconds !== 'number' || typeof check.steps !== 'number' || typeof check.quality !== 'number') return null;
  return check as VideoCheck;
}

/** The saved checks as text for the AI coach, newest first. */
export function videoChecksSummary(checks: VideoCheck[] | undefined): string {
  if (!checks?.length) return '';
  const columns = VIDEO_METRICS.filter(({ key }) => checks.some((c) => c[key] !== undefined));
  return [
    'Video form checks (2D estimates from a side-view phone video, one clip each; typical ranges: ' +
      columns.map((c) => `${c.key} ${c.typical}`).join('; ') +
      '):',
    ['date', 'seconds', 'steps', ...columns.map((c) => `${c.key}_${c.unit.replace(/[^a-z%]/gi, '') || 'deg'}`)].join(','),
    ...checks
      .slice(0, 10)
      .map((c) =>
        [c.date, c.seconds, c.steps, ...columns.map((col) => (c[col.key] === undefined ? '' : String(c[col.key])))].join(',')
      ),
  ].join('\n');
}
