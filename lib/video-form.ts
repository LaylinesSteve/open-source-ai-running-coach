/**
 * Running form from a phone video, from the body points MediaPipe Pose finds in each frame.
 * A clip from the side gives the landing and posture numbers. A clip from straight behind gives the
 * left-right numbers: hip drop, knee angle, step width and heel whip. The view is found from the clip.
 * Pure math with no browser or server APIs, so it runs in the browser and in tests.
 *
 * The numbers are 2D estimates from one camera. They are good for tracking change over time and
 * spotting big issues, not for lab-grade biomechanics.
 */

/** One MediaPipe landmark: x and y from 0 to 1 across the frame, v = visibility from 0 to 1. */
export type Landmark = { x: number; y: number; v: number };
/** Body points in one frame, or null when no person was found. t is in seconds. */
export type PoseFrame = { t: number; points: Landmark[] | null };

/** Where the camera was. A saved check with no view is a side-view check. */
export type VideoView = 'side' | 'rear';

export type VideoCheck = {
  id: string;
  view?: VideoView;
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
  // From behind. "Left" and "right" are the runner's own sides.
  /** Degrees the hip of the lifted leg sits below the hip of the standing leg, at the middle of the stance. */
  hipDropLeft?: number;
  hipDropRight?: number;
  /** Degrees the standing knee angles in toward the other leg (negative: out), at the middle of the stance. */
  kneeInLeft?: number;
  kneeInRight?: number;
  /** How far apart the left and the right foot land from side to side, each from the line under the middle of the hips, in % of leg length. Clearly below 0: the feet cross over. */
  stepWidth?: number;
  /** Degrees the foot leans from upright, seen from behind, just after it leaves the ground. Positive: the heel is in toward the other leg. It includes the normal turn-out of the foot. */
  heelWhipLeft?: number;
  heelWhipRight?: number;
  /** Share of frames with a clear pose, 0 to 1. */
  quality: number;
};

export type VideoAnalysis = {
  check: Omit<VideoCheck, 'id' | 'at' | 'date'>;
  /** A typical landing, for the picture on the page. */
  landingTime?: number;
  problems: string[];
  /** Set when the tool found a view that it does not read. The athlete can still say what the view is. */
  refusedView?: 'front' | 'angle';
};

/** Plain-language explanations and typical ranges, for the page and the AI coach. */
export type VideoMetricKey =
  | 'cadence'
  | 'shinAngle'
  | 'overstride'
  | 'kneeAtLanding'
  | 'kneeInStance'
  | 'trunkLean'
  | 'bounce'
  | 'hipDropLeft'
  | 'hipDropRight'
  | 'kneeInLeft'
  | 'kneeInRight'
  | 'stepWidth'
  | 'heelWhipLeft'
  | 'heelWhipRight';

export const VIDEO_METRICS: {
  key: VideoMetricKey;
  label: string;
  unit: string;
  decimals: number;
  typical: string;
  /** The views that give this number. */
  views: VideoView[];
}[] = [
  { key: 'cadence', label: 'Cadence', unit: 'spm', decimals: 0, typical: 'most runners 160–185', views: ['side', 'rear'] },
  { key: 'shinAngle', label: 'Shin angle at landing', unit: '°', decimals: 0, typical: 'near vertical, 0–8°', views: ['side'] },
  { key: 'overstride', label: 'Foot lands ahead of hip', unit: '% leg', decimals: 0, typical: 'under about 20%', views: ['side'] },
  { key: 'kneeAtLanding', label: 'Knee bend at landing', unit: '°', decimals: 0, typical: 'about 15–25°', views: ['side'] },
  { key: 'kneeInStance', label: 'Deepest knee bend in stance', unit: '°', decimals: 0, typical: 'about 35–50°', views: ['side'] },
  { key: 'trunkLean', label: 'Forward lean', unit: '°', decimals: 0, typical: 'a slight lean, 3–10°', views: ['side'] },
  { key: 'bounce', label: 'Hip bounce per step', unit: '% leg', decimals: 1, typical: 'about 6–11%', views: ['side'] },
  { key: 'hipDropLeft', label: 'Hip drop, left foot down', unit: '°', decimals: 0, typical: 'about 2–6°; rough from a phone video, so watch the change between clips', views: ['rear'] },
  { key: 'hipDropRight', label: 'Hip drop, right foot down', unit: '°', decimals: 0, typical: 'about 2–6°; rough from a phone video, so watch the change between clips', views: ['rear'] },
  { key: 'kneeInLeft', label: 'Left knee angle inward', unit: '°', decimals: 0, typical: 'near straight, under about 10°', views: ['rear'] },
  { key: 'kneeInRight', label: 'Right knee angle inward', unit: '°', decimals: 0, typical: 'near straight, under about 10°', views: ['rear'] },
  { key: 'stepWidth', label: 'Step width', unit: '% leg', decimals: 0, typical: 'narrow in running, about 1–10%; clearly below 0 is a crossover', views: ['rear'] },
  { key: 'heelWhipLeft', label: 'Left heel whip', unit: '°', decimals: 0, typical: 'often 0–10° inward, because most feet point a little out; over about 15° is worth a look', views: ['rear'] },
  { key: 'heelWhipRight', label: 'Right heel whip', unit: '°', decimals: 0, typical: 'often 0–10° inward, because most feet point a little out; over about 15° is worth a look', views: ['rear'] },
];

/** The view of a saved check. Checks from before the rear view have none: they are side-view checks. */
export function viewOf(check: { view?: unknown }): VideoView {
  return check.view === 'rear' ? 'rear' : 'side';
}

/** The numbers of one view, in the order of the page. */
export function metricsOf(view: VideoView) {
  return VIDEO_METRICS.filter((m) => m.views.includes(view));
}

export const VIEW_LABEL: Record<VideoView, string> = { side: 'From the side', rear: 'From behind' };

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
/**
 * The view, from the width of the shoulders in the picture as a share of leg length. Square to the camera the
 * shoulders are about 0.4 of a leg apart; from the side they are in line, and the arm swing opens them a little.
 */
const SIDE_MAX_SHOULDERS = 0.2;
const REAR_MIN_SHOULDERS = 0.3;
/** From behind: the other foot must be this share of leg length lower before the standing leg changes. */
const STANCE_SWITCH = 0.04;
/** From behind: the fewest steps of one leg for a number of that leg. */
const MIN_SIDE_STEPS = 3;
/** From behind: a step lifts the other foot at least this share of leg length above the standing foot. */
const MIN_FOOT_LIFT = 0.15;
/** From behind: steps a minute of running. A walk has no flight, and its hips are lowest between the steps. */
const REAR_CADENCE: [number, number] = [130, 240];
/** The length of one running step, as a share of the hip-knee-ankle length. It sets the speed of the run from the cadence. */
const STEP_SHARE = 1.3;
/** Degrees the camera may be off the line of the run: for the hip, knee and heel numbers, and for any number. */
const MAX_STRAIGHT_ANGLE = 6;
const MAX_REAR_ANGLE = 20;
/** Degrees the standing knee is bent forward at the middle of the stance, for a typical runner. */
const STANCE_KNEE_BEND = 42;
/** From behind: the leg must be this share of the picture height for a hip drop number. */
const MIN_REAR_LEG = 0.22;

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

type Clear = { t: number; points: Landmark[] };

/** What the camera saw: the runner from the side, from behind, from the front, or from an angle between them. */
type Seen = VideoView | 'front' | 'angle';

/**
 * Where the camera was. Left and right labels of the pose model are not trusted from behind (the model can swap
 * them), so front and behind also use the feet: a foot on the ground that points away from the camera has its toe
 * higher in the picture than its heel.
 */
function seenFrom(all: Clear[], pt: (f: Clear, i: number) => P): Seen {
  // The longer leg of each frame is the scale: the lifted leg points at the camera and looks short.
  const legOf = (f: Clear, s: Side) => dist(pt(f, SIDES[s].hip), pt(f, SIDES[s].knee)) + dist(pt(f, SIDES[s].knee), pt(f, SIDES[s].ankle));
  const longer = (f: Clear) => Math.max(legOf(f, 'left'), legOf(f, 'right')) || 1;
  // Only the frames where the athlete runs: one foot is off the ground. An athlete who stands and waits, with
  // the chest to the camera, does not set the view.
  const running = all.filter((f) => Math.abs(pt(f, SIDES.left.ankle).y - pt(f, SIDES.right.ankle).y) > 0.08 * longer(f));
  const usable = running.length >= 20 ? running : all;
  const width = median(usable.map((f) => Math.abs(pt(f, SIDES.left.shoulder).x - pt(f, SIDES.right.shoulder).x) / longer(f))) ?? 0;
  if (width < SIDE_MAX_SHOULDERS) return 'side';
  if (width < REAR_MIN_SHOULDERS) {
    // A runner who crosses the picture is seen from the side. A wide lens shows the shoulders at an angle near the
    // edges. The size of the runner is the size when near: a runner who moves away from the camera does not cross.
    const across = usable.map((f) => (pt(f, SIDES.left.hip).x + pt(f, SIDES.right.hip).x) / 2);
    const sizes = usable.map(longer).sort((a, b) => a - b);
    const near = sizes[Math.floor(0.9 * (sizes.length - 1))] || 1;
    return Math.max(...across) - Math.min(...across) > near ? 'side' : 'angle';
  }
  // From behind the runner's left is at the left of the picture.
  const leftAtLeft = median(usable.map((f) => Math.sign(pt(f, SIDES.right.shoulder).x - pt(f, SIDES.left.shoulder).x))) ?? 0;
  const toeUp = median(
    usable.map((f) => {
      const low: Side = pt(f, SIDES.left.ankle).y >= pt(f, SIDES.right.ankle).y ? 'left' : 'right';
      return pt(f, SIDES[low].heel).y - pt(f, SIDES[low].toe).y;
    })
  ) ?? 0;
  return leftAtLeft < 0 && toeUp < 0 ? 'front' : 'rear';
}

/**
 * Form numbers from a running clip, filmed from the side or from straight behind.
 * `aspect` is the video's width divided by its height, because MediaPipe gives x and y as shares of each.
 * `view` is the athlete's own answer; without it the view is found from the clip.
 */
export function analyzeVideoPoses(frames: PoseFrame[], aspect: number, view?: VideoView): VideoAnalysis {
  const problems: string[] = [];
  const pt = (f: Clear, i: number): P => ({ x: f.points[i].x * aspect, y: f.points[i].y });
  const hipMid = (f: Clear) => mid(pt(f, SIDES.left.hip), pt(f, SIDES.right.hip));
  const legIn = (f: Clear) =>
    median(
      (Object.keys(SIDES) as Side[]).map(
        (s) => dist(pt(f, SIDES[s].hip), pt(f, SIDES[s].knee)) + dist(pt(f, SIDES[s].knee), pt(f, SIDES[s].ankle))
      )
    ) ?? 0;
  // The size of the runner for the cut test: the longer leg. From behind the lifted leg points at the camera and
  // looks short, so the middle of the two legs changes from frame to frame with no cut.
  const sizeIn = (f: Clear) =>
    Math.max(...(Object.keys(SIDES) as Side[]).map((s) => dist(pt(f, SIDES[s].hip), pt(f, SIDES[s].knee)) + dist(pt(f, SIDES[s].knee), pt(f, SIDES[s].ankle))));
  const shoulderShare = (f: Clear) => Math.abs(pt(f, SIDES.left.shoulder).x - pt(f, SIDES.right.shoulder).x) / (sizeIn(f) || 1);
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
        // A cut changes both measures of size. One bad point on one leg changes only one of them.
        (Math.min(Math.abs(Math.log(sizeIn(frame) / (sizeIn(last) || 1))), Math.abs(Math.log(legIn(frame) / (legIn(last) || 1)))) > Math.log(1.35) ||
          dist(hipMid(frame), hipMid(last)) > 0.6 * legIn(last) ||
          // A jump from side-on to square-on between two frames is a cut to another camera.
          (shoulderShare(frame) < SIDE_MAX_SHOULDERS) !== (shoulderShare(last) < SIDE_MAX_SHOULDERS) &&
            Math.abs(shoulderShare(frame) - shoulderShare(last)) > REAR_MIN_SHOULDERS - SIDE_MAX_SHOULDERS + 0.05);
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
  const empty: VideoAnalysis = { check: { seconds: round(seconds, 1) ?? 0, steps: 0, quality: round(quality, 2) ?? 0 }, problems };

  if (seconds < MIN_SECONDS || usable.length < 20) {
    problems.push(
      `Your whole body, feet included, needs to be clearly in view for at least ${MIN_SECONDS} seconds in a row. Film from the side or from straight behind, or use Start at to skip to the running.`
    );
    return empty;
  }

  const fps = (usable.length - 1) / (usable[usable.length - 1].t - usable[0].t || 1);

  const legScale = median(usable.map(legIn)) ?? 0;
  if (legScale <= 0) return empty;
  const seen: Seen = view ?? seenFrom(usable, pt);
  if (seen === 'angle') {
    problems.push(`The camera looks at you from an angle. Film from straight to the side, or from straight behind, so the numbers mean something.`);
    return { ...empty, refusedView: 'angle' };
  }
  if (seen === 'front') {
    problems.push(`This looks filmed from the front. Film from straight behind, or from the side.`);
    return { ...empty, refusedView: 'front' };
  }
  if (seen === 'rear') return analyzeRear(usable, pt, { seconds, quality, problems });
  empty.check.view = 'side';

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
      view: 'side',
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

/**
 * The left-right numbers from a clip filmed from straight behind.
 *
 * The standing leg is the leg with the lower foot. Each stretch with one standing leg is a step, and its numbers
 * are read around the frame where the hips are lowest: the middle of the stance, where the leg takes the most load.
 * Lengths are a share of the standing leg in the same frame, so a runner who moves away from the camera, and gets
 * smaller in the picture, gives the same numbers as a runner on a treadmill.
 *
 * Two camera faults change these numbers, so both are measured from the clip:
 * - a phone that is not level adds its tilt to one side and takes it from the other. The hips go up and down
 *   along the true upright once a step, so the direction of that movement gives the tilt, and it is taken out.
 *   The trunk is not used: a runner can lean to one side.
 * - a camera that is not straight behind shows the forward bend of the knee as a sideways bend, and shows one
 *   hip higher. While a foot is on the ground the hips go forward over it; seen from one side, that is a sideways
 *   movement of the foot against the hips, and its speed gives the angle. The direction of the feet is not used:
 *   feet turn out, and not by the same amount. A small angle is taken out of the knee number; with a larger one
 *   the hip, knee and heel numbers are not given.
 */
function analyzeRear(
  usable: Clear[],
  rawPt: (f: Clear, i: number) => P,
  base: { seconds: number; quality: number; problems: string[] }
): VideoAnalysis {
  const { problems } = base;
  const check: VideoAnalysis['check'] = { view: 'rear', seconds: round(base.seconds, 1) ?? 0, steps: 0, quality: round(base.quality, 2) ?? 0 };
  const empty: VideoAnalysis = { check, problems };
  const fps = (usable.length - 1) / (usable[usable.length - 1].t - usable[0].t || 1);
  const other = (side: Side): Side => (side === 'left' ? 'right' : 'left');

  // The tilt of the picture, from the hips. They go up and down along the true upright once a step. Each point is
  // added to the point one step later: the bounce stays, and what comes once a stride (the sway from side to side,
  // a hip that drops more on one leg) goes out, because it has the other sign one step later. The slow movement
  // across the picture is taken out too. With too little bounce to read (below 1% of the leg), the trunk gives the tilt.
  const middle = usable.map((f) => mid(rawPt(f, SIDES.left.hip), rawPt(f, SIDES.right.hip)));
  const bounceCadence = cadenceFromBounce(smooth(middle.map((c) => c.y)), fps);
  const oneStep = bounceCadence && bounceCadence >= REAR_CADENCE[0] && bounceCadence <= REAR_CADENCE[1] ? (fps * 60) / bounceCadence : fps * 0.35;
  const centre: P[] = [];
  for (let i = 0; i + oneStep < middle.length - 1; i++) {
    const at = i + oneStep;
    const [lo, part] = [Math.floor(at), at - Math.floor(at)];
    const later = { x: middle[lo].x * (1 - part) + middle[lo + 1].x * part, y: middle[lo].y * (1 - part) + middle[lo + 1].y * part };
    centre.push({ x: (middle[i].x + later.x) / 2, y: (middle[i].y + later.y) / 2 });
  }
  const reach = Math.max(2, Math.round(oneStep));
  let [sxx, syy, sxy] = [0, 0, 0];
  centre.forEach((c, i) => {
    const part = centre.slice(Math.max(0, i - reach), i + reach + 1);
    const dx = c.x - part.reduce((sum, p) => sum + p.x, 0) / part.length;
    const dy = c.y - part.reduce((sum, p) => sum + p.y, 0) / part.length;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  });
  const rawSize = median(usable.map((f) => Math.max(...(Object.keys(SIDES) as Side[]).map((sd) => dist(rawPt(f, SIDES[sd].hip), rawPt(f, SIDES[sd].knee)) + dist(rawPt(f, SIDES[sd].knee), rawPt(f, SIDES[sd].ankle)))))) ?? 1;
  const bounces = centre.length >= 20 && syy > 2 * sxx && Math.sqrt(syy / centre.length) > 0.01 * rawSize;
  const tilt = bounces
    ? -0.5 * Math.atan2(2 * sxy, syy - sxx)
    : median(
        usable.map((f) => {
          const shoulder = mid(rawPt(f, SIDES.left.shoulder), rawPt(f, SIDES.right.shoulder));
          const hip = mid(rawPt(f, SIDES.left.hip), rawPt(f, SIDES.right.hip));
          return Math.atan2(shoulder.x - hip.x, hip.y - shoulder.y);
        })
      ) ?? 0;
  const [cosT, sinT] = [Math.cos(-tilt), Math.sin(-tilt)];
  const pt = (f: Clear, i: number): P => {
    const p = rawPt(f, i);
    return { x: p.x * cosT - p.y * sinT, y: p.x * sinT + p.y * cosT };
  };

  // The runner's own sides, from the picture and not from the labels of the model, in each frame: from behind,
  // the leg at the left of the picture is the left leg, and the hips do not cross.
  const leg = (f: Clear, side: Side) => {
    const swapped = pt(f, SIDES.right.hip).x < pt(f, SIDES.left.hip).x;
    const s = SIDES[swapped ? other(side) : side];
    return { hip: pt(f, s.hip), knee: pt(f, s.knee), ankle: pt(f, s.ankle), heel: pt(f, s.heel), toe: pt(f, s.toe) };
  };
  const legLen = (f: Clear, side: Side) => {
    const l = leg(f, side);
    return dist(l.hip, l.knee) + dist(l.knee, l.ankle);
  };
  const longLeg = (f: Clear) => Math.max(legLen(f, 'left'), legLen(f, 'right')) || 1;
  const hipMid = (f: Clear) => mid(leg(f, 'left').hip, leg(f, 'right').hip);
  const hipY = smooth(usable.map((f) => hipMid(f).y));

  // How much lower the left foot is than the right foot, as a share of the leg. The standing leg changes only
  // when the other foot is clearly lower, so jitter makes no step.
  const lower = smooth(usable.map((f) => (leg(f, 'left').ankle.y - leg(f, 'right').ankle.y) / longLeg(f)));
  const standing: Side[] = [];
  let now: Side = lower[0] >= 0 ? 'left' : 'right';
  for (const d of lower) {
    if (now === 'left' ? d < -STANCE_SWITCH : d > STANCE_SWITCH) now = other(now);
    standing.push(now);
  }
  // Steps: the stretches between two changes. The first and the last stretch are cut by the clip, so they are left
  // out. A real step lifts the other foot well off the ground; a shorter or flatter stretch is jitter of the model.
  const changes: number[] = [];
  for (let i = 1; i < standing.length; i++) if (standing[i] !== standing[i - 1]) changes.push(i);
  const minFrames = Math.max(2, Math.round((fps * 60) / 300));
  const steps: { side: Side; from: number; to: number }[] = [];
  for (let k = 0; k + 1 < changes.length; k++) {
    const [from, to] = [changes[k], changes[k + 1] - 1];
    const lift = Math.max(...lower.slice(from, to + 1).map(Math.abs));
    if (to - from + 1 >= minFrames && lift >= MIN_FOOT_LIFT) steps.push({ side: standing[from], from, to });
  }
  const count = (side: Side) => steps.filter((step) => step.side === side).length;
  // The time of one step: over each run of steps that follow each other with no gap, from its first change to
  // its last change. A lost step, or a false short one, then moves the cadence very little.
  let [runTime, runSteps] = [0, 0];
  for (let k = 0; k < steps.length; ) {
    let end = k;
    while (end + 1 < steps.length && steps[end + 1].from === steps[end].to + 1) end++;
    runTime += usable[Math.min(steps[end].to + 1, usable.length - 1)].t - usable[steps[k].from].t;
    runSteps += end - k + 1;
    k = end + 1;
  }
  const stepTime = runSteps ? runTime / runSteps : 0;
  const cadence = stepTime && stepTime > 0 ? 60 / stepTime : undefined;
  if (steps.length < MIN_STEPS || count('left') < MIN_SIDE_STEPS || count('right') < MIN_SIDE_STEPS || !cadence) {
    problems.push('Too few steps were found. Use a clip of at least 10 seconds of steady running, filmed from straight behind with your feet in view.');
    return empty;
  }
  if (cadence < REAR_CADENCE[0] || cadence > REAR_CADENCE[1]) {
    problems.push('This does not look like steady running. The check from behind needs 10 seconds or more of running, not walking.');
    return empty;
  }

  // +1 when the other leg is at the right of the picture: the direction of "in".
  const inward = (f: Clear, side: Side) => Math.sign(leg(f, other(side)).hip.x - leg(f, side).hip.x) || 1;
  // The frames around the middle of each stance: the lowest hips, and a third of the stance around them.
  const middles = steps.map((step) => {
    let at = step.from;
    for (let i = step.from; i <= step.to; i++) if (hipY[i] > hipY[at]) at = i;
    const half = Math.max(1, Math.round((step.to - step.from + 1) / 6));
    const frames: Clear[] = [];
    for (let i = Math.max(step.from, at - half); i <= Math.min(step.to, at + half); i++) frames.push(usable[i]);
    return { at, frames };
  });

  // Where the runner goes, against the line of the camera. The standing foot stays on the ground and the hips go
  // forward over it. From straight behind that movement is toward the camera and cannot be seen; from one side it
  // shows as the foot going sideways against the hips. Its speed, against the speed of the run, is the angle.
  const drifts = steps.flatMap((step) => {
    const quarter = Math.max(1, Math.round((step.to - step.from + 1) / 4));
    const midAt = Math.round((step.from + step.to) / 2);
    const [a, b] = [Math.max(step.from, midAt - quarter), Math.min(step.to, midAt + quarter)];
    const dt = usable[b].t - usable[a].t;
    if (b <= a || dt <= 0) return [];
    const at = (i: number) => (leg(usable[i], step.side).ankle.x - hipMid(usable[i]).x) / longLeg(usable[i]);
    return [(at(b) - at(a)) / dt];
  });
  // Leg lengths a second: a step of STEP_SHARE leg lengths at the cadence of the clip.
  const speed = (STEP_SHARE * cadence) / 60;
  const heading = Math.asin(Math.max(-1, Math.min(1, -(median(drifts) ?? 0) / speed)));
  const offLine = Math.abs(deg(heading));
  if (offLine > MAX_REAR_ANGLE) {
    problems.push('The camera is not straight behind you. Put the phone on the line you run on, at hip height, so it looks at the middle of your back, and try again.');
    return empty;
  }
  const straight = offLine <= MAX_STRAIGHT_ANGLE;
  if (!straight) {
    problems.push('The camera is a little to one side of your line, so the hip, knee and heel numbers are left out. Put the phone straight behind you, at hip height, for those.');
  }
  // A runner who is small in the picture has hips only a few points apart, and the hip drop is then noise.
  const size = median(usable.map((f) => longLeg(f))) ?? 0;
  const bigEnough = size >= MIN_REAR_LEG;
  if (!bigEnough) problems.push('You are small in the picture, so there is no hip drop number and the other numbers are rough. Move the phone closer, with your whole body still in view.');

  const values: Record<'hipDrop' | 'kneeIn' | 'offset' | 'whip', Record<Side, number[]>> = {
    hipDrop: { left: [], right: [] },
    kneeIn: { left: [], right: [] },
    offset: { left: [], right: [] },
    whip: { left: [], right: [] },
  };
  const mids: { t: number; drop: number }[] = [];
  steps.forEach((step, k) => {
    const { side } = step;
    const { at, frames } = middles[k];
    const read = (fn: (f: Clear) => number) => median(frames.map(fn));

    const drop = read((f) => {
      const stand = leg(f, side).hip;
      const lifted = leg(f, other(side)).hip;
      return deg(Math.atan2(lifted.y - stand.y, Math.abs(lifted.x - stand.x)));
    });
    const kneeIn = read((f) => {
      const l = leg(f, side);
      const thigh = { x: l.knee.x - l.hip.x, y: l.knee.y - l.hip.y };
      const shin = { x: l.ankle.x - l.knee.x, y: l.ankle.y - l.knee.y };
      const seen = deg(Math.atan2(thigh.x * shin.y - thigh.y * shin.x, thigh.x * shin.x + thigh.y * shin.y));
      // The knee is bent forward in the stance. Seen a little from one side, that bend looks like a bend to the side.
      return inward(f, side) * (seen - STANCE_KNEE_BEND * Math.sin(heading));
    });
    // How far the foot is on its own side of the line through the middle of the hips.
    const offset = read((f) => (inward(f, side) * (hipMid(f).x - leg(f, side).ankle.x) * 100) / (legLen(f, side) || 1));
    if (drop !== undefined && bigEnough && straight) values.hipDrop[side].push(drop);
    if (kneeIn !== undefined && straight) values.kneeIn[side].push(kneeIn);
    if (offset !== undefined) values.offset[side].push(offset);
    if (drop !== undefined) mids.push({ t: usable[at].t, drop });

    // Heel whip: after this step the foot leaves the ground. In the first part of the next step the sole faces
    // the camera, with the heel above the toe; the lean of the heel-to-toe line from upright is the whip.
    const next = steps[k + 1];
    if (straight && next && next.from === step.to + 1) {
      const until = next.from + Math.max(1, Math.round(0.4 * (next.to - next.from)));
      const angles: number[] = [];
      for (let i = next.from; i <= Math.min(until, next.to); i++) {
        const f = usable[i];
        const l = leg(f, side);
        // Only frames with the sole toward the camera: the toe is well below the heel.
        if (l.toe.y - l.heel.y < 0.15 * (legLen(f, other(side)) || 1)) continue;
        angles.push(inward(f, side) * deg(Math.atan2(l.heel.x - l.toe.x, l.toe.y - l.heel.y)));
      }
      const whip = median(angles);
      if (whip !== undefined) values.whip[side].push(whip);
    }
  });

  // The picture on the page: a step with a typical hip drop.
  const typicalDrop = median(mids.map((m) => m.drop)) ?? 0;
  const picture = [...mids].sort((a, b) => Math.abs(a.drop - typicalDrop) - Math.abs(b.drop - typicalDrop))[0];

  const of = (list: number[]) => (list.length >= MIN_SIDE_STEPS ? median(list) : undefined);
  const leftOffset = of(values.offset.left);
  const rightOffset = of(values.offset.right);
  if (straight && values.whip.left.length < MIN_SIDE_STEPS && values.whip.right.length < MIN_SIDE_STEPS) {
    problems.push('Your heels were not clear after push-off, so there is no heel whip number. Keep your feet in view.');
  }
  if (Math.abs(deg(tilt)) > 6) problems.push('The phone was not level. The numbers allow for that, but a level phone gives a better left against right comparison.');
  if (fps < 24) problems.push('The video has few frames a second, so the numbers are rough.');

  return {
    check: {
      ...check,
      steps: steps.length,
      cadence: round(cadence, 0),
      hipDropLeft: round(of(values.hipDrop.left), 0),
      hipDropRight: round(of(values.hipDrop.right), 0),
      kneeInLeft: round(of(values.kneeIn.left), 0),
      kneeInRight: round(of(values.kneeIn.right), 0),
      stepWidth: leftOffset === undefined || rightOffset === undefined ? undefined : round(leftOffset + rightOffset, 0),
      heelWhipLeft: round(of(values.whip.left), 0),
      heelWhipRight: round(of(values.whip.right), 0),
    },
    landingTime: picture?.t,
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
  hipDropLeft: [-30, 30],
  hipDropRight: [-30, 30],
  kneeInLeft: [-45, 45],
  kneeInRight: [-45, 45],
  stepWidth: [-60, 80],
  heelWhipLeft: [-60, 60],
  heelWhipRight: [-60, 60],
  quality: [0, 1],
};

/** A clean copy of a check sent by a browser, or null. */
export function sanitizeVideoCheck(raw: unknown): VideoCheck | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !/^[a-z0-9-]{6,40}$/i.test(r.id)) return null;
  if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
  const view = viewOf(r);
  const check: Record<string, unknown> = { id: r.id, date: r.date, at: new Date().toISOString(), view };
  // Only the numbers of the view of the check: a rear check cannot carry a shin angle.
  const allowed = new Set<string>(['seconds', 'steps', 'quality', ...metricsOf(view).map((m) => m.key)]);
  for (const [key, [min, max]] of Object.entries(RANGES) as [keyof VideoCheck, [number, number]][]) {
    if (!allowed.has(key)) continue;
    const value = r[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) check[key] = value;
  }
  if (typeof check.seconds !== 'number' || typeof check.steps !== 'number' || typeof check.quality !== 'number') return null;
  return check as VideoCheck;
}

/** What the rear numbers mean, for the AI coach. */
const REAR_NOTES =
  "left and right are the runner's own sides. " +
  'hipDropLeft is measured while the LEFT foot is on the ground: it is how far the RIGHT hip sits below the left hip (negative: the right hip is higher). ' +
  'hipDropRight is measured while the right foot is on the ground: how far the left hip sits below the right hip. ' +
  'When you write to the athlete, say "hip drop when you stand on your left leg", not "left hip drop". ' +
  'Hip drop is the tilt of the line through the two hip points at the middle of the stance; phone pose points make it rough, with a few degrees of error. ' +
  'kneeInLeft and kneeInRight: the angle of the standing knee seen from behind, positive when the knee points in toward the other leg, negative when it points out. ' +
  'stepWidth: how far apart the left and the right foot land from side to side, each measured from the line under the middle of the hips; near 0 means the feet land on one line, and clearly negative means they cross over. ' +
  'heelWhipLeft and heelWhipRight: how far the foot leans from upright, seen from behind, just after it leaves the ground; positive when the heel is in toward the other leg. It includes the normal turn-out of the foot, so a few degrees inward is usual. ' +
  'A phone that is not level or not straight behind the runner, and a runner who is not on the middle line of the picture, change the left and the right number in opposite directions, and the tool removes only part of that. ' +
  'Treat a left-right difference of less than about 5 degrees in one clip as no difference, and call it an imbalance only when it repeats across clips';

/** The saved checks as text for the AI coach, newest first: one table for each camera view. */
export function videoChecksSummary(checks: VideoCheck[] | undefined): string {
  if (!checks?.length) return '';
  const table = (view: VideoView): string => {
    const rows = checks.filter((c) => viewOf(c) === view).slice(0, 10);
    const columns = metricsOf(view).filter(({ key }) => rows.some((c) => c[key] !== undefined));
    if (!rows.length || !columns.length) return '';
    const what = view === 'rear' ? 'a phone video filmed from straight behind' : 'a side-view phone video';
    return [
      `Video form checks, ${VIEW_LABEL[view].toLowerCase()} (2D estimates from ${what}, one clip each; ` +
        (view === 'rear' ? `${REAR_NOTES}. ` : '') +
        'typical ranges: ' +
        columns.map((c) => `${c.key} ${c.typical}`).join('; ') +
        '):',
      ['date', 'seconds', 'steps', ...columns.map((c) => `${c.key}_${c.unit.replace(/[^a-z%]/gi, '') || 'deg'}`)].join(','),
      ...rows.map((c) => [c.date, c.seconds, c.steps, ...columns.map((col) => (c[col.key] === undefined ? '' : String(c[col.key])))].join(',')),
    ].join('\n');
  };
  return [table('side'), table('rear')].filter(Boolean).join('\n\n');
}
