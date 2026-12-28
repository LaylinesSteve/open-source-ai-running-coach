'use client';

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { LOAD, type LoadSnapshot } from '@/lib/load-types';
import { PATH_MAX_DAYS, PATH_MIN_RUN_WEEKS, PATH_WEEKS, fitnessPath } from '@/lib/os-fitness-path';
import type { OsPlanInfo, OsPlanWeek, OsWeekDay, WeekLoad } from '@/lib/os-types';
import { FORM_LIMITS, formLevel, formState, loadReady } from './load-view';
import { LEVEL_COLOR, T, card, cardTitle } from './theme';

/** CSS of the card. The page adds it to its own rules. */
export const CSS = `
  .os-path-chart { border-radius: ${T.radiusSm}px; }
  .os-path-chart:focus-visible { outline: 2px solid ${T.text}; outline-offset: 2px; }
`;

type Props = {
  training: LoadSnapshot | null | undefined;
  plan: OsPlanInfo | null | undefined;
  week: OsWeekDay[] | undefined;
  planWeeks: OsPlanWeek[] | undefined;
  load: WeekLoad[] | undefined;
  today: string;
};

/** One point of the chart: a real day of the past, or a day of the estimate. */
type Point = { date: string; fitness: number; form: number; estimate: boolean };

const PAST_COLOR = T.text;
const PATH_COLOR = T.orange;

/** The chart shows at least this many past days, and at most as many as the days to the race. */
const PAST_MIN_DAYS = 28;
/** The past line needs this many days to show a trend. */
const MIN_CHART_DAYS = 14;

// The viewBox is the width of the card on a 390 px phone, so the SVG text has its real size there.
const W = 312;
const H = 190;
const LEFT = 32;
const RIGHT = 8;
/** Room above the plot for the name of the race. */
const TOP = 22;
const PLOT_H = 130;
const BASE = TOP + PLOT_H;
const PLOT_W = W - LEFT - RIGHT;

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function one(value: number): string {
  return finite(value).toFixed(1);
}

function signed(value: number): string {
  const v = finite(value);
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

/** A round number at or above the value, for the top of the axis. */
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
  return m && d ? `${Number(m)}/${Number(d)}` : '';
}

function longDay(ymd: string): string {
  const d = dateOf(ymd);
  return d ? d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : ymd;
}

/** A race name that fits the top of the chart. */
function shortName(name: string): string {
  const clean = name.trim() || 'Race day';
  return clean.length > 26 ? `${clean.slice(0, 25).trimEnd()}…` : clean;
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

function Chart({ points, today, raceDate, raceName }: { points: Point[]; today: string; raceDate?: string; raceName: string }) {
  const titleId = useId();
  const descId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const last = points.length - 1;
  const [picked, setPicked] = useState<number | null>(null);
  const active = picked === null ? last : Math.min(Math.max(0, picked), last);

  const hasPath = points.some((p) => p.estimate);
  // The index of today: the last real day. The estimate starts there.
  const todayIdx = points.reduce((at, p, i) => (p.estimate ? at : i), 0);
  const raceIdx = hasPath ? last : -1;
  const max = niceMax(Math.max(10, ...points.map((p) => finite(p.fitness))));
  const x = (i: number) => LEFT + (last > 0 ? (i / last) * PLOT_W : PLOT_W / 2);
  const y = (v: number) => BASE - (Math.max(0, finite(v)) / max) * PLOT_H;
  const line = (from: number, to: number) =>
    points
      .slice(from, to + 1)
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(from + i).toFixed(1)} ${y(p.fitness).toFixed(1)}`)
      .join(' ');

  const first = points[0];
  const now = points[todayIdx];
  const end = points[last];
  const point = points[active];
  const isRace = active === raceIdx;
  const desc = hasPath
    ? `The solid line is your real fitness from ${longDay(first.date)} to today, ${longDay(now.date)}: it went from ${one(first.fitness)} to ${one(now.fitness)}. The dashed line is the estimate to race day, ${longDay(end.date)}: fitness ${one(end.fitness)} and form ${signed(end.form)}.`
    : `Your real fitness from ${longDay(first.date)} to ${longDay(end.date)}: it went from ${one(first.fitness)} to ${one(end.fitness)}.`;

  // Labels under the plot. One that would touch its neighbour stays out: the readout has every date.
  const todayX = x(todayIdx);
  const showStart = todayX - LEFT > 62;
  const showRaceDate = hasPath && W - RIGHT - todayX > 62;
  const showToday = now.date === today;

  function pick(e: PointerEvent<SVGRectElement>) {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || last <= 0) return;
    // The pointer position in viewBox units.
    const vx = ((e.clientX - box.left) / box.width) * W;
    setPicked(Math.min(last, Math.max(0, Math.round(((vx - LEFT) / PLOT_W) * last))));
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
        className="os-path-chart"
        tabIndex={0}
        role="group"
        aria-label={`Fitness by day${hasPath ? ', with the estimate to race day' : ''}. Use the left and right arrow keys to read a day.`}
        onKeyDown={onKey}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-labelledby={`${titleId} ${descId}`}
          style={{ width: '100%', height: 'auto', display: 'block', fontVariantNumeric: T.nums, touchAction: 'pan-y' }}
        >
          <title id={titleId}>{hasPath ? `Fitness: the past and the estimate to ${raceName}` : 'Fitness: the past weeks'}</title>
          <desc id={descId}>{desc}</desc>

          {[0, max / 2, max].map((v) => (
            <g key={v}>
              <line x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} stroke={v === 0 ? T.lineStrong : T.line} strokeWidth={1} />
              <text x={LEFT - 5} y={y(v) + 4} textAnchor="end" fontSize={12} fill={T.muted}>
                {v}
              </text>
            </g>
          ))}

          {/* Today: a grey line through the plot, with its word under the axis. */}
          {hasPath && <line x1={todayX} x2={todayX} y1={TOP} y2={BASE + 4} stroke={T.lineField} strokeWidth={1} />}
          {showStart && (
            <text x={LEFT} y={BASE + 18} fontSize={12} fill={T.muted}>
              {monthDay(first.date)}
            </text>
          )}
          {showToday && (
            <text x={Math.min(Math.max(todayX, LEFT + 17), W - 19)} y={BASE + 18} textAnchor="middle" fontSize={12} fontWeight={700} fill={T.text}>
              Today
            </text>
          )}

          {/* Race day: an orange line with the name of the race over it and the date under it. */}
          {hasPath && (
            <>
              <line x1={x(raceIdx)} x2={x(raceIdx)} y1={TOP - 4} y2={BASE + 4} stroke={PATH_COLOR} strokeWidth={1.5} />
              <text x={W - RIGHT} y={12} textAnchor="end" fontSize={12} fontWeight={700} fill={T.orangeText}>
                {shortName(raceName)}
              </text>
              {showRaceDate && (
                <text x={W - RIGHT} y={BASE + 18} textAnchor="end" fontSize={12} fill={T.muted}>
                  {monthDay(raceDate ?? end.date)}
                </text>
              )}
            </>
          )}

          {todayIdx > 0 && <path d={line(0, todayIdx)} fill="none" stroke={PAST_COLOR} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
          {hasPath && <path d={line(todayIdx, last)} fill="none" stroke={PATH_COLOR} strokeWidth={2.5} strokeDasharray="5 4" strokeLinejoin="round" />}
          {hasPath && <circle cx={x(raceIdx)} cy={y(end.fitness)} r={4.5} fill={PATH_COLOR} stroke={T.bg} strokeWidth={1.5} />}

          <line x1={x(active)} x2={x(active)} y1={TOP} y2={BASE} stroke={T.text} strokeWidth={0.75} opacity={0.5} />
          <circle cx={x(active)} cy={y(point.fitness)} r={3.5} fill={point.estimate ? T.bg : PAST_COLOR} stroke={point.estimate ? T.orangeStrong : PAST_COLOR} strokeWidth={2} />

          {/* The layer that reads the pointer: hover with a mouse, tap or drag on a phone. */}
          <rect x={LEFT} y={TOP} width={PLOT_W} height={PLOT_H} fill="transparent" onPointerMove={pick} onPointerDown={pick} style={{ cursor: 'crosshair' }} />
        </svg>
      </div>

      <p aria-live="polite" style={{ margin: 0, fontSize: 13, color: T.muted, fontVariantNumeric: T.nums }}>
        <span style={{ fontWeight: 700, color: T.text }}>
          {isRace ? `Race day, ${longDay(point.date)}` : active === todayIdx && hasPath ? `Today, ${longDay(point.date)}` : longDay(point.date)}
          {point.estimate ? ' (estimate)' : ''}:
        </span>{' '}
        fitness {one(point.fitness)}, form {signed(point.form)} ({formState(point.form)})
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 16, height: 3, background: PAST_COLOR }} />
          Your fitness so far
        </span>
        {hasPath && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span aria-hidden="true" style={{ width: 16, height: 0, borderTop: `3px dashed ${PATH_COLOR}` }} />
            Estimate if you run the plan (dashed)
          </span>
        )}
      </div>
    </div>
  );
}

export default function FitnessPathCard({ training, plan, week, planWeeks, load, today }: Props) {
  const ready = loadReady(training);
  const path = fitnessPath({ training: ready ? training : null, plan, week, planWeeks, load, today });
  const raceName = (plan?.raceName ?? '').trim() || 'race day';

  // The real days up to today. The estimate starts at today, so today is not in this list when the estimate is there.
  const rawDays = training?.days;
  const real: Point[] = (Array.isArray(rawDays) ? rawDays : [])
    .filter((d) => d && typeof d.date === 'string' && d.date <= today)
    .map((d) => ({ date: d.date, fitness: finite(d.fitness), form: finite(d.form), estimate: false }));
  const ok = path.status === 'ok' && path.series.length > 1;
  const keep = ok ? Math.min(LOAD.showDays, Math.max(PAST_MIN_DAYS, path.series.length)) : LOAD.showDays;
  const past = real.filter((d) => !ok || d.date < today).slice(-keep);
  const points: Point[] = ok
    ? [
        ...past,
        ...path.series.map((d, i) => ({ date: d.date, fitness: d.fitness, form: d.form, estimate: i > 0 })),
      ]
    : past;
  const showChart = ready && (ok || points.length >= MIN_CHART_DAYS);

  const raceFitness = finite(path.raceFitness);
  const raceForm = finite(path.raceForm);
  const todayFitness = finite(path.todayFitness);
  const lower = ok && raceFitness < todayFitness;
  const loaded = ok && raceForm < FORM_LIMITS.loaded;
  const smallDrop = lower && todayFitness - raceFitness <= todayFitness * 0.1;
  const days = finite(path.daysToRace);
  const weeksNeeded = Math.round(LOAD.minHistoryDays / 7);

  let missing = '';
  if (path.status === 'no-plan') {
    missing = 'No race plan is linked yet. Link a plan with a race date, and this card shows where your fitness goes by race day.';
  } else if (path.status === 'race-past') {
    missing = `${plan?.raceName?.trim() || 'Your race'} was on ${longDay(path.raceDate ?? '')}. Link your next race plan to see the road to it.`;
  } else if (path.status === 'warmup') {
    missing = `The fitness numbers need about ${weeksNeeded} weeks of your training first. Sync Strava, and import your gym history, to fill this.`;
  } else if (path.status === 'race-today') {
    missing = `Race day is here. You start with a fitness of ${one(todayFitness)} and a form of ${signed(finite(path.todayForm))} (${formState(finite(path.todayForm))}). Have a great race.`;
  } else if (path.status === 'few-run-weeks') {
    missing =
      days > PATH_MAX_DAYS
        ? 'The race is too far away for an estimate that means something. The line shows your fitness so far.'
        : `The estimate needs run miles in at least ${PATH_MIN_RUN_WEEKS} of your last ${PATH_WEEKS} full weeks, and it has ${path.runWeeks}. Log or sync your runs to fill this. The line shows your fitness so far.`;
  }

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px 10px' }}>
        <h2 style={cardTitle}>FITNESS TO RACE DAY</h2>
        {ok && (
          <span style={{ background: T.subtle, color: T.muted, padding: '6px 12px', borderRadius: T.radius, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: T.nums }}>
            {days === 1 ? 'Race is tomorrow' : `${days} days to go`}
          </span>
        )}
      </div>

      {ok ? (
        <>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.muted, overflowWrap: 'anywhere' }}>
            Where your fitness goes if you run the plan from now to {raceName}.
          </p>
          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: 0 }}>
            <Tile label="Fitness today" value={one(todayFitness)} />
            <Tile
              label="Projected peak"
              value={one(finite(path.peakFitness))}
              note={path.peakDate === today ? 'today' : path.peakDate === path.raceDate ? 'on race day' : `on ${longDay(path.peakDate ?? '')}`}
            />
            <Tile label="Form on race day" value={signed(raceForm)} note={formState(raceForm)} noteColor={LEVEL_COLOR[formLevel(raceForm)].text} />
          </dl>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: T.text, fontVariantNumeric: T.nums }}>
            On race day the estimate has your fitness at {one(raceFitness)}, {signed(finite(path.fitnessChange))} from today.
          </p>
        </>
      ) : (
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.muted, fontVariantNumeric: T.nums, overflowWrap: 'anywhere' }}>{missing}</p>
      )}

      {showChart && points.length > 0 && <Chart points={points} today={today} raceDate={path.raceDate} raceName={raceName} />}

      {loaded && (
        <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.orangeTint, fontSize: 14, lineHeight: 1.45, color: T.text, fontVariantNumeric: T.nums }}>
          <strong>The taper may be too short.</strong> The estimate has you still carrying fatigue on race day: form {signed(raceForm)}, below the “loaded”
          line of {FORM_LIMITS.loaded}. Fewer miles in the last two weeks would let your legs freshen up.
        </p>
      )}

      {lower && (
        <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.orangeTint, fontSize: 14, lineHeight: 1.45, color: T.text, fontVariantNumeric: T.nums }}>
          <strong>Fitness on race day is lower than today.</strong> The estimate goes from {one(todayFitness)} to {one(raceFitness)}: the plan asks for less
          training load than you carry now.{smallDrop ? ' A small drop like this is normal in a taper.' : ''}
        </p>
      )}

      {ok && (
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted, fontVariantNumeric: T.nums }}>
          This is an estimate, not a promise. It assumes you run the planned miles of each week ({Math.round(finite(path.plannedMiles))} miles from now to the
          day before the race) and keep your other training as it is. It uses your own recent load per mile: {finite(path.loadPerMile).toFixed(1)} load for
          each mile, from your last {PATH_WEEKS} full weeks. Fitness is a {LOAD.fitnessDays}-day average of your daily load, and form is fitness minus
          fatigue: above {FORM_LIMITS.fresh} is fresh, below {FORM_LIMITS.loaded} is loaded.
          {finite(path.weeksNoGoal) > 0
            ? ` The plan gives no miles for ${path.weeksNoGoal} ${path.weeksNoGoal === 1 ? 'week' : 'weeks'} on the way, so the estimate has no runs there.`
            : ''}
        </p>
      )}
    </section>
  );
}
