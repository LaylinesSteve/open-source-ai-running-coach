'use client';

import { useRef, useState, type CSSProperties } from 'react';
import {
  analyzeVideoPoses,
  VIDEO_METRICS,
  type PoseFrame,
  type VideoAnalysis,
  type VideoCheck,
} from '@/lib/video-form';

/**
 * Video form check: the athlete picks a side-view clip, MediaPipe Pose finds their body points
 * frame by frame in this browser, and lib/video-form.ts turns them into landing and posture numbers.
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

const card: CSSProperties = { background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem' };
const muted: CSSProperties = { color: '#a3a3a3', fontSize: '0.9rem', margin: 0 };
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

/** Draws the landing frame with the body lines on top. */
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
  // A plumb line through the hips shows where the foot lands compared with the body.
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
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [speed, setSpeed] = useState(1);
  const [startAt, setStartAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [result, setResult] = useState<VideoAnalysis | null>(null);
  const [saved, setSaved] = useState(false);

  async function analyze(file: File) {
    setBusy(true);
    setResult(null);
    setSaved(false);
    setNote('Loading the pose model (about 9 MB the first time)…');
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    let landmarker: Landmarker | null = null;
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
        const time = from + n * step;
        await seek(video, time);
        const found = landmarker.detectForVideo(video, Math.round(time * 1000) + 1).landmarks[0];
        frames.push({
          // Real time, so a slow-motion clip gives the true cadence.
          t: time / speed,
          points: found ? found.map((p) => ({ x: p.x, y: p.y, v: p.visibility ?? 1 })) : null,
        });
        if (n % 10 === 0) setNote(`Finding your body points: ${Math.round((n / total) * 100)}%`);
      }

      const analysis = analyzeVideoPoses(frames, video.videoWidth / video.videoHeight);
      if (analysis.check.cadence && analysis.check.cadence < 110 && speed === 1) {
        analysis.problems.push('Cadence looks very low. If this is a slow-motion video, choose its speed and try again.');
      }
      setResult(analysis);
      setNote('');
      const landing = analysis.landingTime;
      const frame = landing === undefined ? undefined : frames.find((f) => Math.abs(f.t - landing) < 1e-6);
      if (frame && canvas.current) await drawLanding(video, canvas.current, { ...frame, t: frame.t * speed });
    } catch {
      setNote('Could not read that video. Try an MP4 or MOV clip filmed on your phone.');
    } finally {
      landmarker?.close();
      URL.revokeObjectURL(url);
      setBusy(false);
    }
  }

  async function save() {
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
      setSaved(true);
    } else {
      setNote(data?.error ?? 'Could not save this check. Try again.');
    }
  }

  async function remove(id: string) {
    if (!apiUrl || !window.confirm('Delete this video check?')) return;
    const res = await fetch(`${apiUrl}?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    if (res?.ok && Array.isArray(data.videoChecks)) onChecks(data.videoChecks);
  }

  const shown = result ? VIDEO_METRICS.filter(({ key }) => result.check[key] !== undefined) : [];
  const historyColumns = VIDEO_METRICS.filter(({ key }) => checks.some((c) => c[key] !== undefined));

  return (
    <section>
      <h2 style={{ fontFamily: '"Bebas Neue", sans-serif', fontSize: '1.35rem', letterSpacing: '0.02em', margin: '2.5rem 0 0.5rem' }}>
        Video form check{' '}
        <span style={{ fontFamily: "'Syne', system-ui, sans-serif", fontSize: '0.75rem', color: '#a3a3a3', letterSpacing: 0, verticalAlign: 'middle' }}>
          BETA
        </span>
      </h2>
      <p style={{ ...muted, marginBottom: '0.75rem' }}>
        Film 10–20 seconds of steady running from the side, with your whole body and feet in view. A treadmill is
        easiest: put the phone at hip height, 3–4 metres away. Your video is read in this browser and never uploaded.
        Only the numbers are saved.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
        <input
          ref={input}
          type="file"
          accept="video/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void analyze(file);
          }}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          style={{ ...buttonStyle, opacity: busy ? 0.6 : 1 }}
        >
          {busy ? 'Working…' : 'Choose a video'}
        </button>
        <label style={{ ...muted, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          Start at
          <input
            type="number"
            min={0}
            step={1}
            value={startAt}
            onChange={(e) => setStartAt(Math.max(0, Number(e.target.value) || 0))}
            disabled={busy}
            aria-label="Start at, in seconds"
            style={{ width: '4.5rem', padding: '0.45rem', borderRadius: 8, border: '1px solid #262626', background: '#141414', color: '#f5f5f5', fontFamily: 'inherit' }}
          />
          s
        </label>
        <label style={{ ...muted, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          Video speed
          <select
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            disabled={busy}
            style={{ padding: '0.45rem', borderRadius: 8, border: '1px solid #262626', background: '#141414', color: '#f5f5f5', fontFamily: 'inherit' }}
          >
            <option value={1}>Normal</option>
            <option value={4}>Slow motion (120 fps)</option>
            <option value={8}>Slow motion (240 fps)</option>
          </select>
        </label>
        {note && (
          <p role="status" style={{ ...muted, flexBasis: '100%' }}>
            {note}
          </p>
        )}
      </div>

      {/* One canvas that stays mounted, so the landing picture can be drawn before the results render. */}
      <canvas
        ref={canvas}
        aria-label="Your landing, with body lines and a line straight down through your hips"
        style={{
          maxWidth: '100%',
          borderRadius: 6,
          marginTop: '1rem',
          display: result?.landingTime === undefined ? 'none' : 'block',
        }}
      />
      {result && (
        <div style={{ ...card, marginTop: '1rem' }}>
          {result.problems.map((problem) => (
            <p key={problem} role="alert" style={{ color: '#fbbf24', fontSize: '0.9rem', margin: '0 0 0.5rem' }}>
              {problem}
            </p>
          ))}
          {shown.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <tbody>
                {shown.map(({ key, label, unit, decimals, typical }) => (
                  <tr key={key} style={{ borderBottom: '1px solid #262626' }}>
                    <td style={{ ...cell, textAlign: 'left' }}>{label}</td>
                    <td style={{ ...cell, fontWeight: 600 }}>
                      {(result.check[key] as number).toFixed(decimals)} {unit}
                    </td>
                    <td style={{ ...cell, color: '#a3a3a3', whiteSpace: 'normal' }}>{typical}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p style={{ ...muted, marginTop: '0.75rem' }}>
            {result.check.steps} foot strikes in {result.check.seconds} seconds. These are 2D estimates from one camera:
            good for tracking change and spotting big issues, not lab measurements.
          </p>
          {apiUrl && result.check.steps > 0 && (
            <button type="button" onClick={save} disabled={saved} style={{ ...buttonStyle, marginTop: '0.75rem', opacity: saved ? 0.6 : 1 }}>
              {saved ? 'Saved' : 'Save this check'}
            </button>
          )}
        </div>
      )}

      {checks.length > 0 && (
        <div style={{ ...card, marginTop: '1rem', padding: 0, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #262626' }}>
                <th style={{ ...cell, textAlign: 'left', color: '#a3a3a3' }}>Saved check</th>
                {historyColumns.map(({ key, label, unit }) => (
                  <th key={key} style={{ ...cell, color: '#a3a3a3' }}>
                    {label} ({unit})
                  </th>
                ))}
                <th style={cell} />
              </tr>
            </thead>
            <tbody>
              {checks.map((check) => (
                <tr key={check.id} style={{ borderBottom: '1px solid #262626' }}>
                  <td style={{ ...cell, textAlign: 'left' }}>{shortDate(check.date)}</td>
                  {historyColumns.map(({ key, decimals }) => (
                    <td key={key} style={cell}>
                      {typeof check[key] === 'number' ? (check[key] as number).toFixed(decimals) : ''}
                    </td>
                  ))}
                  <td style={cell}>
                    {apiUrl && (
                      <button
                        type="button"
                        onClick={() => remove(check.id)}
                        aria-label={`Delete the check from ${shortDate(check.date)}`}
                        style={{ background: 'none', border: 'none', color: '#a3a3a3', cursor: 'pointer', fontSize: '1rem' }}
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
      )}
    </section>
  );
}
