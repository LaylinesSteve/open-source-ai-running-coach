'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  analyzeVideoPoses,
  metricsOf,
  viewOf,
  VIEW_LABEL,
  type PoseFrame,
  type VideoAnalysis,
  type VideoCheck,
  type VideoView,
} from '@/lib/video-form';

/**
 * Video form check, with one place for a clip filmed from the side and one for a clip filmed from behind.
 * The athlete picks a clip, MediaPipe Pose finds
 * their body points frame by frame in this browser, and lib/video-form.ts turns them into numbers:
 * landing and posture from the side, the left-right numbers from behind.
 * The video never leaves the device. Only the numbers are saved.
 */

const MEDIAPIPE_VERSION = '1.4.0';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task';
const SAMPLE_FPS = 30;
const MAX_SECONDS = 20;
/** Lines drawn on the landing picture: shoulders, hips and both legs. */
const BONES: [number, number][] = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
  [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
];

const card: CSSProperties = { background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 8, padding: '1rem' };
const muted: CSSProperties = { color: 'var(--c-muted)', fontSize: '0.9rem', margin: 0 };
const cell: CSSProperties = { padding: '0.45rem 0.6rem', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };

type Landmarker = {
  detectForVideo: (video: HTMLVideoElement, timestamp: number) => { landmarks: { x: number; y: number; visibility?: number }[][] };
  close: () => void;
};

async function loadLandmarker(): Promise<Landmarker> {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const files = await FilesetResolver.forVisionTasks(WASM_URL);
  const options = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO' as const,
    numPoses: 1,
  });
  try {
    return (await PoseLandmarker.createFromOptions(files, options('GPU'))) as unknown as Landmarker;
  } catch {
    return (await PoseLandmarker.createFromOptions(files, options('CPU'))) as unknown as Landmarker;
  }
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener('seeked', done);
      resolve();
    };
    video.addEventListener('seeked', done);
    video.currentTime = time;
  });
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** Draws the landing frame (from behind: the middle of a stance) with the body lines on top. */
async function drawLanding(video: HTMLVideoElement, canvas: HTMLCanvasElement, frame: PoseFrame) {
  await seek(video, frame.t);
  const scale = Math.min(1, 640 / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx || !frame.points) return;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const at = (i: number) => [frame.points![i].x * canvas.width, frame.points![i].y * canvas.height] as const;
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#e85d04';
  for (const [a, b] of BONES) {
    ctx.beginPath();
    ctx.moveTo(...at(a));
    ctx.lineTo(...at(b));
    ctx.stroke();
  }
  // A plumb line through the hips shows where the foot lands compared with the body: ahead of it from the side,
  // and on which side of the midline from behind.
  const [hx] = at(23);
  const [hx2] = at(24);
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = '#f5f5f5';
  ctx.beginPath();
  ctx.moveTo((hx + hx2) / 2, 0);
  ctx.lineTo((hx + hx2) / 2, canvas.height);
  ctx.stroke();
  ctx.setLineDash([]);
}

const SPOTS: { view: VideoView; title: string; shows: string; place: string; button: string }[] = [
  {
    view: 'side',
    title: 'Side view',
    shows: 'Shows your landing, knee bend, lean and bounce.',
    place: 'Put the phone straight to your side.',
    button: 'Choose a side video',
  },
  {
    view: 'rear',
    title: 'Back view',
    shows: 'Shows your hip drop, knee angle, step width and heel whip, left against right.',
    place: 'Put the phone straight behind you, on the line you run on.',
    button: 'Choose a back video',
  },
];
const FILMED: Record<VideoView, string> = { side: 'from the side', rear: 'from behind' };

/** The clip that was read last, kept so it can be read again as the other view with no second wait. */
type Clip = { frames: PoseFrame[]; aspect: number; speed: number; video: HTMLVideoElement; url: string };
/** A clip that does not look like the view of the place it was put in. The athlete says what to do. */
type Question = { found: VideoView | 'front' | 'angle'; problems: string[] };
/** What one place shows. */
type Pane = { note: string; question: Question | null; result: VideoAnalysis | null; saved: boolean; pictured: boolean };
const EMPTY_PANE: Pane = { note: '', question: null, result: null, saved: false, pictured: false };

export default function VideoCheckPanel({
  apiUrl,
  checks,
  onChecks,
  buttonStyle,
}: {
  /** The video-checks route of this page's data, or null when the page can't save. */
  apiUrl: string | null;
  checks: VideoCheck[];
  onChecks: (checks: VideoCheck[]) => void;
  buttonStyle: CSSProperties;
}) {
  const sideInput = useRef<HTMLInputElement>(null);
  const rearInput = useRef<HTMLInputElement>(null);
  const sideCanvas = useRef<HTMLCanvasElement>(null);
  const rearCanvas = useRef<HTMLCanvasElement>(null);
  const sideCard = useRef<HTMLDivElement>(null);
  const rearCard = useRef<HTMLDivElement>(null);
  const inputs = { side: sideInput, rear: rearInput };
  const canvases = { side: sideCanvas, rear: rearCanvas };
  const cards = { side: sideCard, rear: rearCard };
  const clip = useRef<Clip | null>(null);
  const alive = useRef(true);
  const [speed, setSpeed] = useState(1);
  const [startAt, setStartAt] = useState(0);
  /** The place that reads a clip now. One clip at a time: the pose model is heavy. */
  const [working, setWorking] = useState<VideoView | null>(null);
  const busy = working !== null;
  // Each place keeps its own note, question and result: a back video must not remove a side result that is not saved.
  const [panes, setPanes] = useState<Record<VideoView, Pane>>({ side: EMPTY_PANE, rear: EMPTY_PANE });
  const patch = (view: VideoView, change: Partial<Pane>) =>
    setPanes((before) => ({ ...before, [view]: { ...before[view], ...change } }));

  function release() {
    if (clip.current) URL.revokeObjectURL(clip.current.url);
    clip.current = null;
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      release();
    };
  }, []);

  /** A question needs the kept clip. When the clip goes, or its settings change, the question goes too. */
  function dropQuestions(note = '') {
    setPanes((before) => ({
      side: before.side.question ? { ...before.side, question: null, note } : before.side,
      rear: before.rear.question ? { ...before.rear, question: null, note } : before.rear,
    }));
  }

  /** A changed Start at or Video speed does not apply to a clip that is already read. */
  function settingChanged() {
    if (!panes.side.question && !panes.rear.question) return;
    release();
    dropQuestions('Choose the video again to use the new setting.');
  }

  /** Shows the numbers of the kept clip, read as `view`, in the place of that view. */
  async function show(view: VideoView, analysis: VideoAnalysis) {
    const kept = clip.current;
    if (!kept) return;
    if (analysis.check.cadence && analysis.check.cadence < 110 && kept.speed === 1) {
      analysis.problems.push('Cadence looks very low. If this is a slow-motion video, choose its speed and try again.');
    }
    patch(view, { result: analysis, question: null, saved: false, note: '', pictured: false });
    const landing = analysis.landingTime;
    const frame = landing === undefined ? undefined : kept.frames.find((f) => Math.abs(f.t - landing) < 1e-6);
    const target = canvases[view].current;
    if (!frame || !target) return;
    // The picture is an extra: the numbers stay when it cannot be drawn.
    try {
      await drawLanding(kept.video, target, { ...frame, t: frame.t * kept.speed });
      patch(view, { pictured: true });
    } catch {
      /* no picture */
    }
  }

  async function analyze(file: File, place: VideoView) {
    setWorking(place);
    release();
    dropQuestions();
    patch(place, { ...EMPTY_PANE, note: 'Loading the pose model (about 9 MB the first time)…' });
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    let landmarker: Landmarker | null = null;
    let kept = false;
    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(new Error('video'));
      });
      // Some phones only allow seeking after the video has started once.
      await video.play().catch(() => undefined);
      video.pause();
      landmarker = await loadLandmarker();

      const from = Math.min(Math.max(0, startAt), Math.max(0, (video.duration || 0) - 1));
      const length = Math.min((video.duration || 0) - from, MAX_SECONDS * speed);
      const step = 1 / (SAMPLE_FPS * speed);
      const frames: PoseFrame[] = [];
      const total = Math.floor(length / step);
      for (let n = 0; n < total; n++) {
        // The athlete left the page: stop, and keep nothing.
        if (!alive.current) return;
        const time = from + n * step;
        await seek(video, time);
        const found = landmarker.detectForVideo(video, Math.round(time * 1000) + 1).landmarks[0];
        frames.push({
          // Real time, so a slow-motion clip gives the true cadence.
          t: time / speed,
          points: found ? found.map((p) => ({ x: p.x, y: p.y, v: p.visibility ?? 1 })) : null,
        });
        if (n % 10 === 0) patch(place, { note: `Finding your body points: ${Math.round((n / total) * 100)}%` });
      }
      if (!alive.current) return;

      clip.current = { frames, aspect: video.videoWidth / video.videoHeight, speed, video, url };
      kept = true;
      // The tool also looks at the view by itself: a clip in the wrong place gives numbers that mean nothing.
      const found = analyzeVideoPoses(frames, clip.current.aspect);
      const seen = found.check.view ?? found.refusedView;
      if (seen === undefined || seen === place) {
        await show(place, found);
      } else {
        patch(place, { note: '', question: { found: seen, problems: found.problems } });
      }
    } catch {
      release();
      kept = false;
      patch(place, { ...EMPTY_PANE, note: 'Could not read that video. Try an MP4 or MOV clip filmed on your phone.' });
    } finally {
      // A clip that was not kept has no other owner of its address.
      if (!kept) URL.revokeObjectURL(url);
      landmarker?.close();
      setWorking(null);
    }
  }

  /** The athlete's answer to the question in the place `from`: read the kept clip as `view`. */
  async function readAs(from: VideoView, view: VideoView) {
    const kept = clip.current;
    if (!kept || busy) return;
    setWorking(view);
    try {
      patch(from, { question: null, note: '' });
      await show(view, analyzeVideoPoses(kept.frames, kept.aspect, view));
      // The numbers are now in the other place, which can be off the screen on a phone.
      if (from !== view) cards[view].current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } finally {
      setWorking(null);
    }
  }

  async function save(view: VideoView) {
    const result = panes[view].result;
    if (!apiUrl || !result) return;
    const check = { ...result.check, id: crypto.randomUUID().slice(0, 18), date: localToday() };
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(check),
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    if (res?.ok && Array.isArray(data.videoChecks)) {
      onChecks(data.videoChecks);
      patch(view, { saved: true, note: '' });
    } else {
      patch(view, { note: data?.error ?? 'Could not save this check. Try again.' });
    }
  }

  async function remove(id: string) {
    if (!apiUrl || !window.confirm('Delete this video check?')) return;
    const res = await fetch(`${apiUrl}?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    if (res?.ok && Array.isArray(data.videoChecks)) onChecks(data.videoChecks);
  }

  const field: CSSProperties = { padding: '0.45rem', borderRadius: 8, border: '1px solid var(--c-line)', background: 'var(--c-card)', color: 'var(--c-text)', fontFamily: 'inherit' };
  const quiet: CSSProperties = { ...buttonStyle, background: 'transparent', border: '1px solid var(--c-line-strong)', color: 'var(--c-text)' };
  const other = (view: VideoView): VideoView => (view === 'side' ? 'rear' : 'side');

  return (
    <section>
      <h2 style={{ fontFamily: '"Bebas Neue", sans-serif', fontSize: '1.35rem', letterSpacing: '0.02em', margin: '2.5rem 0 0.5rem' }}>
        Video form check{' '}
        <span style={{ fontFamily: "'Syne', system-ui, sans-serif", fontSize: '0.75rem', color: 'var(--c-muted)', letterSpacing: 0, verticalAlign: 'middle' }}>
          BETA
        </span>
      </h2>
      <p style={{ ...muted, marginBottom: '0.75rem' }}>
        Film 10–20 seconds of steady running with your whole body and feet in view. A treadmill is easiest: put the
        phone at hip height, 3–4 metres away. There is one place for a side video and one for a back video, because
        each shows different things. Your video is read in this browser and never uploaded. Only the numbers are saved.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
        <label style={{ ...muted, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          Start at
          <input
            type="number"
            min={0}
            step={1}
            value={startAt}
            onChange={(e) => {
              setStartAt(Math.max(0, Number(e.target.value) || 0));
              settingChanged();
            }}
            disabled={busy}
            aria-label="Start at, in seconds"
            style={{ ...field, width: '4.5rem' }}
          />
          s
        </label>
        <label style={{ ...muted, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          Video speed
          <select value={speed} onChange={(e) => {
              setSpeed(Number(e.target.value));
              settingChanged();
            }} disabled={busy} style={field}>
            <option value={1}>Normal</option>
            <option value={4}>Slow motion (120 fps)</option>
            <option value={8}>Slow motion (240 fps)</option>
          </select>
        </label>
        <p style={muted}>These apply to both videos.</p>
      </div>

      {SPOTS.map(({ view, title, shows, place, button }) => {
        const mine = working === view;
        const { note, saved } = panes[view];
        const rows = checks.filter((c) => viewOf(c) === view);
        const columns = metricsOf(view).filter(({ key }) => rows.some((c) => c[key] !== undefined));
        const here = panes[view].result;
        const asked = panes[view].question;
        const shown = here ? metricsOf(view).filter(({ key }) => here.check[key] !== undefined) : [];
        return (
          <div key={view} ref={cards[view]} style={{ ...card, marginTop: '1rem', scrollMarginTop: '1rem' }}>
            <h3 style={{ fontFamily: '"Bebas Neue", sans-serif', fontSize: '1.15rem', letterSpacing: '0.02em', fontWeight: 400, margin: '0 0 0.25rem' }}>
              {title}
            </h3>
            <p style={{ ...muted, marginBottom: '0.75rem' }}>
              {shows} {place}
            </p>
            <input
              ref={inputs[view]}
              type="file"
              accept="video/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void analyze(file, view);
              }}
            />
            <button
              type="button"
              onClick={() => inputs[view].current?.click()}
              disabled={busy}
              style={{ ...buttonStyle, opacity: busy ? 0.6 : 1 }}
            >
              {mine ? 'Working…' : button}
            </button>
            {note && (
              <p role="status" style={{ ...muted, marginTop: '0.75rem' }}>
                {note}
              </p>
            )}

            {asked && (
              <div role="alert" style={{ marginTop: '0.75rem' }}>
                <p style={{ color: 'var(--c-warn-text)', fontSize: '0.9rem', margin: '0 0 0.5rem' }}>
                  {asked.found === 'side' || asked.found === 'rear'
                    ? `This video looks filmed ${FILMED[asked.found]}, not ${FILMED[view]}.`
                    : asked.problems.join(' ')}
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  {/* Not for a clip from the front: read as a back video, it has left and right the wrong way. */}
                  {asked.found !== 'front' && (
                    <button type="button" onClick={() => readAs(view, other(view))} disabled={busy} style={buttonStyle}>
                      Read it as a {view === 'side' ? 'back' : 'side'} video
                    </button>
                  )}
                  <button type="button" onClick={() => readAs(view, view)} disabled={busy} style={quiet}>
                    It is filmed {FILMED[view]}. Read it anyway
                  </button>
                </div>
              </div>
            )}

            {/* The canvas stays mounted, so the landing picture can be drawn before the results render. */}
            <canvas
              ref={canvases[view]}
              aria-label={
                view === 'rear'
                  ? 'The middle of one step from behind, with body lines and a line straight down through your hips'
                  : 'Your landing, with body lines and a line straight down through your hips'
              }
              style={{
                maxWidth: '100%',
                borderRadius: 6,
                marginTop: '1rem',
                display: here && panes[view].pictured ? 'block' : 'none',
              }}
            />
            {here && (
              <div style={{ marginTop: '1rem' }}>
                {here.problems.map((problem) => (
                  <p key={problem} role="alert" style={{ color: 'var(--c-warn-text)', fontSize: '0.9rem', margin: '0 0 0.5rem' }}>
                    {problem}
                  </p>
                ))}
                {view === 'rear' && shown.length > 0 && (
                  <p style={{ ...muted, margin: '0 0 0.5rem' }}>
                    Left and right are your own sides. A knee or heel number above 0 points in toward your other leg,
                    and a number below 0 points out.
                  </p>
                )}
                {shown.length > 0 && (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                    <tbody>
                      {shown.map(({ key, label, unit, decimals, typical }) => (
                        <tr key={key} style={{ borderBottom: '1px solid var(--c-line)' }}>
                          <td style={{ ...cell, textAlign: 'left', whiteSpace: 'normal' }}>{label}</td>
                          <td style={{ ...cell, fontWeight: 600 }}>
                            {(here.check[key] as number).toFixed(decimals)} {unit}
                          </td>
                          <td style={{ ...cell, color: 'var(--c-muted)', whiteSpace: 'normal' }}>{typical}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p style={{ ...muted, marginTop: '0.75rem' }}>
                  {here.check.steps} {view === 'rear' ? 'steps' : 'foot strikes'} in {here.check.seconds} seconds. These are 2D estimates from one
                  camera: good for tracking change and spotting big issues, not lab measurements.
                </p>
                {apiUrl && here.check.steps > 0 && (
                  <button type="button" onClick={() => save(view)} disabled={saved} style={{ ...buttonStyle, marginTop: '0.75rem', opacity: saved ? 0.6 : 1 }}>
                    {saved ? 'Saved' : 'Save this check'}
                  </button>
                )}
              </div>
            )}

            {rows.length > 0 && (
              <div style={{ marginTop: '1rem', borderTop: '1px solid var(--c-line)' }}>
                {/* Outside the table: a caption gets the width of the table and goes off the screen on a phone. */}
                <p id={`video-checks-${view}`} style={{ ...muted, fontSize: '0.85rem', padding: '0.45rem 0' }}>
                  Saved checks: {VIEW_LABEL[view].toLowerCase()}
                  {view === 'rear' ? '. Knee and heel: above 0 is in toward the other leg, below 0 is out.' : ''}
                </p>
                <div style={{ overflowX: 'auto' }}>
                <table aria-labelledby={`video-checks-${view}`} style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--c-line)' }}>
                      <th scope="col" style={{ ...cell, textAlign: 'left', color: 'var(--c-muted)', paddingLeft: 0 }}>Date</th>
                      {columns.map(({ key, label, unit }) => (
                        <th key={key} scope="col" style={{ ...cell, color: 'var(--c-muted)' }}>
                          {label} ({unit})
                        </th>
                      ))}
                      <th style={cell} />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((check) => (
                      <tr key={check.id} style={{ borderBottom: '1px solid var(--c-line)' }}>
                        <td style={{ ...cell, textAlign: 'left', paddingLeft: 0 }}>{shortDate(check.date)}</td>
                        {columns.map(({ key, decimals }) => (
                          <td key={key} style={cell}>
                            {typeof check[key] === 'number' ? (check[key] as number).toFixed(decimals) : ''}
                          </td>
                        ))}
                        <td style={cell}>
                          {apiUrl && (
                            <button
                              type="button"
                              onClick={() => remove(check.id)}
                              aria-label={`Delete the check from ${shortDate(check.date)}, ${VIEW_LABEL[view].toLowerCase()}`}
                              style={{ background: 'none', border: 'none', color: 'var(--c-muted)', cursor: 'pointer', fontSize: '1rem' }}
                            >
                              ×
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
