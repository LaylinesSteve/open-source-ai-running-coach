'use client';

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { LOAD, type LoadDay, type LoadSnapshot, type LoadVerdict } from '@/lib/load-types';
import { FORM_LIMITS, formLevel, formState, loadReady } from './load-view';
import { LEVEL_COLOR, T, card, cardTitle } from './theme';

const FITNESS_COLOR = T.text;
const FATIGUE_COLOR = T.grey;
/** Form bars take the level of the day, the same scale as the Form tile: green, orange (loaded), red (very loaded). */
const formFill = (form: number) => LEVEL_COLOR[formLevel(form)].fill;

type Pill = { background: string; color: string };
const PILL_GOOD: Pill = { background: T.greenTint, color: T.greenText };
const PILL_NEUTRAL: Pill = { background: T.subtle, color: T.muted };

const VERDICT: Record<LoadVerdict, { label: string; pill: Pill }> = {
  warmup: { label: 'Warming up', pill: PILL_NEUTRAL },
  building: { label: 'Building', pill: PILL_GOOD },
  steady: { label: 'Steady', pill: PILL_NEUTRAL },
  overreaching: { label: 'Overreaching', pill: { background: T.redTint, color: T.redText } },
  fresh: { label: 'Fresh', pill: PILL_GOOD },
  detraining: { label: 'Detraining', pill: { background: T.orangeTint, color: T.orangeText } },
};

/** The chart needs this many days to show a trend. */
const MIN_CHART_DAYS = 14;

// The viewBox is the width of the card on a 390 px phone, so the SVG text has its real size there.
const W = 312;
const H = 240;
const LEFT = 32;
const RIGHT = 6;
const TOP = 10;
const LINE_H = 112;
const LINE_BASE = TOP + LINE_H;
const FORM_TOP = LINE_BASE + 16;
const FORM_H = 64;
const FORM_BASE = FORM_TOP + FORM_H;
const PLOT_W = W - LEFT - RIGHT;
/** Half the width of a date label such as "12/21", with a margin: a label near the right edge moves in by this. */
const LABEL_HALF = 18;

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function one(value: number): string {
  return finite(value).toFixed(1);
}

/** A round number at or above the value, for the top of an axis. */
function niceMax(value: number): number {
  for (const step of [10, 20, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500, 600]) {
    if (value <= step) return step;
  }
  return Math.ceil(value / 100) * 100;
}

// Labels in UTC, so the server and the browser give the same text.
function dateOf(ymd: string): Date | null {
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function monthDay(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return `${Number(m)}/${Number(d)}`;
}

function longDay(ymd: string): string {
  const d = dateOf(ymd);
  return d ? d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : ymd;
}

function isMonday(ymd: string): boolean {
  return dateOf(ymd)?.getUTCDay() === 1;
}

function Tile({ label, value, note, noteColor }: { label: string; value: string; note?: string; noteColor?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>{value}</dd>
      {note && <dd style={{ margin: '2px 0 0', fontSize: 12, fontWeight: 600, color: noteColor ?? T.muted }}>{note}</dd>}
    </div>
  );
}

function Chart({ days }: { days: LoadDay[] }) {
  const titleId = useId();
  const descId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const last = days.length - 1;
  const [picked, setPicked] = useState<number | null>(null);
  const active = picked === null ? last : Math.min(Math.max(0, picked), last);

  const lineMax = niceMax(Math.max(10, ...days.map((d) => Math.max(finite(d.fitness), finite(d.fatigue)))));
  const formTopValue = niceMax(Math.max(10, ...days.map((d) => finite(d.form))));
  const formBottomValue = -niceMax(Math.max(10, ...days.map((d) => -finite(d.form))));
  const slot = PLOT_W / days.length;
  const x = (i: number) => LEFT + slot * i + slot / 2;
  const yLine = (v: number) => LINE_BASE - (Math.max(0, finite(v)) / lineMax) * LINE_H;
  const yForm = (v: number) => FORM_TOP + ((formTopValue - finite(v)) / (formTopValue - formBottomValue)) * FORM_H;
  const zero = yForm(0);
  const path = (key: 'fitness' | 'fatigue') =>
    days.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${yLine(d[key]).toFixed(1)}`).join(' ');

  const mondays = days.map((d, i) => ({ date: d.date, i })).filter((t) => isMonday(t.date));
  const day = days[active];
  const first = days[0];
  const end = days[last];
  const desc = `From ${longDay(first.date)} to ${longDay(end.date)}. Fitness went from ${one(first.fitness)} to ${one(end.fitness)}. Fatigue is ${one(end.fatigue)} and form is ${one(end.form)} on the last day. The top lines show fitness and fatigue; the bars below show form around a zero line.`;

  function pick(e: PointerEvent<SVGRectElement>) {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    // The pointer position in viewBox units.
    const vx = ((e.clientX - box.left) / box.width) * W;
    setPicked(Math.min(last, Math.max(0, Math.floor((vx - LEFT) / slot))));
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (e.key === 'Home') setPicked(0);
    else if (e.key === 'End') setPicked(last);
    else if (step !== 0) setPicked(Math.min(last, Math.max(0, active + step)));
    else return;
    e.preventDefault();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        tabIndex={0}
        role="group"
        aria-label="Fitness, fatigue and form by day. Use the left and right arrow keys to read a day."
        onKeyDown={onKey}
        style={{ borderRadius: T.radiusSm }}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-labelledby={`${titleId} ${descId}`}
          style={{ width: '100%', height: 'auto', display: 'block', fontVariantNumeric: T.nums, touchAction: 'pan-y' }}
        >
          <title id={titleId}>{`Fitness, fatigue and form for the last ${Math.round(days.length / 7)} weeks`}</title>
          <desc id={descId}>{desc}</desc>

          {[0, lineMax / 2, lineMax].map((v) => (
            <g key={`line-${v}`}>
              <line x1={LEFT} x2={W - RIGHT} y1={yLine(v)} y2={yLine(v)} stroke={v === 0 ? T.lineStrong : T.line} strokeWidth={1} />
              <text x={LEFT - 5} y={yLine(v) + 4} textAnchor="end" fontSize={12} fill={T.muted}>
                {v}
              </text>
            </g>
          ))}

          {[formTopValue, 0, formBottomValue].map((v) => (
            <g key={`form-${v}`}>
              <line x1={LEFT} x2={W - RIGHT} y1={yForm(v)} y2={yForm(v)} stroke={v === 0 ? T.lineStrong : T.line} strokeWidth={1} />
              <text x={LEFT - 5} y={yForm(v) + 4} textAnchor="end" fontSize={12} fill={T.muted}>
                {v > 0 ? `+${v}` : v}
              </text>
            </g>
          ))}

          {mondays.map((t, n) => (
            <g key={t.date}>
              <line x1={x(t.i)} x2={x(t.i)} y1={FORM_BASE} y2={FORM_BASE + 4} stroke={T.lineStrong} strokeWidth={1} />
              {/* A label on each second Monday, so the text does not overlap on a phone. */}
              {(mondays.length - 1 - n) % 2 === 0 && (
                <text x={Math.min(x(t.i), W - LABEL_HALF)} y={FORM_BASE + 17} textAnchor="middle" fontSize={12} fill={T.muted}>
                  {monthDay(t.date)}
                </text>
              )}
            </g>
          ))}

          {days.map((d, i) => {
            const y = yForm(d.form);
            const h = Math.abs(y - zero);
            if (h < 0.3) return null;
            return (
              <rect
                key={d.date}
                x={x(i) - slot * 0.35}
                y={Math.min(y, zero)}
                width={slot * 0.7}
                height={h}
                fill={formFill(d.form)}
                opacity={i === active ? 1 : 0.8}
              />
            );
          })}

          <path d={path('fatigue')} fill="none" stroke={FATIGUE_COLOR} strokeWidth={1.5} strokeDasharray="4 3" strokeLinejoin="round" />
          <path d={path('fitness')} fill="none" stroke={FITNESS_COLOR} strokeWidth={2.5} strokeLinejoin="round" />

          <line x1={x(active)} x2={x(active)} y1={TOP} y2={FORM_BASE} stroke={T.text} strokeWidth={0.75} opacity={0.5} />
          <circle cx={x(active)} cy={yLine(day.fatigue)} r={3} fill={T.bg} stroke={FATIGUE_COLOR} strokeWidth={1.5} />
          <circle cx={x(active)} cy={yLine(day.fitness)} r={3.5} fill={FITNESS_COLOR} />

          {/* The layer that reads the pointer: hover with a mouse, tap or drag on a phone. */}
          <rect
            x={LEFT}
            y={TOP}
            width={PLOT_W}
            height={FORM_BASE - TOP}
            fill="transparent"
            onPointerMove={pick}
            onPointerDown={pick}
            style={{ cursor: 'crosshair' }}
          />
        </svg>
      </div>

      <p aria-live="polite" style={{ margin: 0, fontSize: 13, color: T.muted, fontVariantNumeric: T.nums }}>
        <span style={{ fontWeight: 700, color: T.text }}>{longDay(day.date)}:</span> fitness {one(day.fitness)}, fatigue {one(day.fatigue)}, form {one(day.form)}, load{' '}
        {Math.round(finite(day.load))}
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 16, height: 3, background: FITNESS_COLOR }} />
          Fitness
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 16, height: 0, borderTop: `2px dashed ${FATIGUE_COLOR}` }} />
          Fatigue (dashed)
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 10, height: 10, background: LEVEL_COLOR.green.fill }} />
          <span aria-hidden="true" style={{ width: 10, height: 10, background: LEVEL_COLOR.amber.fill }} />
          <span aria-hidden="true" style={{ width: 10, height: 10, background: LEVEL_COLOR.red.fill }} />
          Form (bars): green is fresh or balanced, orange is loaded (below {FORM_LIMITS.loaded}), red is very loaded (below {FORM_LIMITS.veryLoaded})
        </span>
      </div>
    </div>
  );
}

function sessions(n: number): string {
  return `${n} ${n === 1 ? 'session' : 'sessions'}`;
}

/** account 'user': a signed-in user. The setup texts with env names are the owner's and do not show. */
export default function FitnessCard({ training, account }: { training: LoadSnapshot | null; account?: 'user' }) {
  const ready = loadReady(training);
  const rawDays = training?.days;
  const days = Array.isArray(rawDays) ? rawDays.filter((d) => d && typeof d.date === 'string') : [];
  // In warm-up the card says that it does not show the three numbers, so the chart stays out too.
  const showChart = ready && days.length >= MIN_CHART_DAYS;
  const verdict = training ? VERDICT[training.verdict] ?? VERDICT.steady : VERDICT.warmup;
  const weeksNeeded = Math.round(LOAD.minHistoryDays / 7);

  const methods = training?.methods;
  const hr = Math.round(finite(methods?.hr));
  const effort = Math.round(finite(methods?.effort));
  const rate = Math.round(finite(methods?.rate));
  const thresholdHr = training?.thresholdHr;
  const noThreshold = !!training && training.thresholdSource === 'none';

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px 10px' }}>
        <h2 style={cardTitle}>FITNESS &amp; FORM</h2>
        {training && (
          <span style={{ ...verdict.pill, padding: '6px 12px', borderRadius: T.radius, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' }}>{verdict.label}</span>
        )}
      </div>

      {training && ready ? (
        <>
          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: 0 }}>
            <Tile label="Fitness" value={one(training.fitness)} />
            <Tile label="Fatigue" value={one(training.fatigue)} />
            <Tile label="Form" value={one(training.form)} note={formState(training.form)} noteColor={LEVEL_COLOR[formLevel(training.form)].text} />
          </dl>
          {training.summary && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: T.text, overflowWrap: 'anywhere' }}>{training.summary}</p>}
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 17 }}>Needs about {weeksNeeded} weeks of history</p>
          <p style={{ margin: 0, fontSize: 14, color: T.muted, fontVariantNumeric: T.nums }}>
            {training
              ? `The model has ${Math.max(0, Math.round(finite(training.historyDays)))} of ${LOAD.minHistoryDays} days. Before that, fitness, fatigue and form are not reliable, so the card does not show them.`
              : 'No training load data yet. Select Sync, and import your gym history, to give the model your sessions.'}
          </p>
        </div>
      )}

      {showChart && <Chart days={days} />}

      {training && ready && (
        <p style={{ margin: 0, fontSize: 14, color: T.muted, fontVariantNumeric: T.nums }}>
          This week: {Math.round(finite(training.weekLoad))} load, 4-week average {Math.round(finite(training.weekLoadAvg4))}
        </p>
      )}

      {noThreshold && (
        <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.orangeTint, fontSize: 14, lineHeight: 1.45, color: T.text }}>
          {account === 'user' ? (
            'No threshold heart rate is known yet, so these numbers come from the time and the kind of each session.'
          ) : (
            <>
              No threshold heart rate is set, so no session can use heart rate. Set <code>OS_THRESHOLD_HR</code> (or <code>OS_MAX_HR</code>), or link Garmin so
              the app can read your heart-rate zones.
            </>
          )}
        </p>
      )}

      {training && (
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted, fontVariantNumeric: T.nums }}>
          Last {LOAD.fitnessDays} days: {sessions(hr)} by heart rate, {sessions(effort)} by Strava relative effort, {sessions(rate)} by a fixed rate for the
          kind of session.{' '}
          {thresholdHr && !noThreshold
            ? `Threshold heart rate: ${Math.round(thresholdHr)} bpm, from ${training.thresholdSource === 'garmin' ? 'your Garmin heart-rate zones' : 'your settings (OS_THRESHOLD_HR or OS_MAX_HR)'}. `
            : ''}
          Fitness is a {LOAD.fitnessDays}-day average of your daily load, fatigue is a {LOAD.fatigueDays}-day average, and form is fitness minus fatigue. These
          numbers are a model estimate from your own sessions. They are not a medical measure.
        </p>
      )}
    </section>
  );
}
