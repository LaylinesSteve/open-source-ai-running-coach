'use client';

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { DRIFT_MIN_MINUTES, type OsRunDetails } from '@/lib/os-trends-types';
import {
  DRIFT_HIGH,
  DRIFT_OK,
  agoText,
  driftLevel,
  driftLine,
  driftMedian,
  driftRuns,
  driftTrend,
  driftWord,
  fmtDrift,
  fmtMi,
  longDay,
  shortDay,
  type DriftRun,
} from '@/lib/os-run-view';
import { LEVEL_COLOR, T, card, cardTitle } from './theme';

/** CSS of the card. The page adds it to its own rules. */
export const CSS: string = `
  .os-drift-plot:focus-visible { outline: 2px solid ${T.text}; outline-offset: 2px; }
`;

// The viewBox is the width of the card on a 390 px phone, so the SVG text has its real size there.
const W = 312;
const H = 166;
const LEFT = 34;
const RIGHT = 8;
const TOP = 12;
const PLOT_H = 120;
const PLOT_W = W - LEFT - RIGHT;
/** Half the width of a date label such as "Mar 8", with a margin. */
const LABEL_HALF = 20;

function Tile({ label, value, note, noteColor }: { label: string; value: string; note?: string; noteColor?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>{value}</dd>
      {note && <dd style={{ margin: '4px 0 0', fontSize: 12, fontWeight: 600, color: noteColor ?? T.muted, overflowWrap: 'anywhere' }}>{note}</dd>}
    </div>
  );
}

function Chart({ runs }: { runs: DriftRun[] }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const last = runs.length - 1;
  const [picked, setPicked] = useState<string | null>(null);
  // The pick is kept by id, so it stays on its run when more runs come in.
  const found = picked === null ? -1 : runs.findIndex((r) => r.id === picked);
  const active = found >= 0 ? found : last;
  const setIndex = (i: number) => setPicked(runs[Math.min(last, Math.max(0, i))].id);

  const values = runs.map((r) => r.drift);
  // The axis stops at 30% and -10%, so the 5% and 10% lines stay apart. A run outside sits on the edge; the text has its real number.
  const hi = Math.min(30, Math.max(15, Math.ceil(Math.max(...values) / 5) * 5));
  const lo = Math.max(-10, Math.min(0, Math.floor(Math.min(...values) / 5) * 5));
  const y = (v: number) => TOP + ((hi - Math.min(hi, Math.max(lo, v))) / (hi - lo)) * PLOT_H;
  const slot = PLOT_W / runs.length;
  const x = (i: number) => LEFT + slot * i + slot / 2;
  const ticks = [lo, 0, DRIFT_OK, DRIFT_HIGH, hi].filter((v, i, all) => all.indexOf(v) === i);
  const run = runs[active];
  const count = { green: 0, amber: 0, red: 0 };
  for (const r of runs) count[driftLevel(r.drift)] += 1;
  const summary = `Heart rate drift of ${runs.length} long ${runs.length === 1 ? 'run' : 'runs'}, from ${longDay(runs[0].date)} to ${longDay(runs[last].date)}. ${count.green} steady (under ${DRIFT_OK}%), ${count.amber} with some fade (${DRIFT_OK} to ${DRIFT_HIGH}%), ${count.red} with a big fade (above ${DRIFT_HIGH}%). The newest run: ${driftLine(runs[last])}.`;

  function pick(e: PointerEvent<SVGRectElement>) {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    const vx = ((e.clientX - box.left) / box.width) * W;
    setIndex(Math.floor((vx - LEFT) / slot));
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (e.key === 'Home') setIndex(0);
    else if (e.key === 'End') setIndex(last);
    else if (step !== 0) setIndex(active + step);
    else return;
    e.preventDefault();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        className="os-drift-plot"
        tabIndex={0}
        role="group"
        aria-label="Heart rate drift by long run. Use the left and right arrow keys to read a run."
        onKeyDown={onKey}
        style={{ borderRadius: T.radiusSm }}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={summary}
          style={{ width: '100%', height: 'auto', display: 'block', fontVariantNumeric: T.nums, touchAction: 'pan-y' }}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line
                x1={LEFT}
                x2={W - RIGHT}
                y1={y(v)}
                y2={y(v)}
                stroke={v === DRIFT_OK ? T.lineField : v === 0 ? T.lineStrong : T.line}
                strokeWidth={v === DRIFT_OK ? 1.5 : 1}
                strokeDasharray={v === DRIFT_OK ? '5 4' : undefined}
              />
              <text x={LEFT - 5} y={y(v) + 4} textAnchor="end" fontSize={12} fontWeight={v === DRIFT_OK ? 700 : 400} fill={v === DRIFT_OK ? T.text : T.muted}>
                {v}%
              </text>
            </g>
          ))}

          <line x1={x(active)} x2={x(active)} y1={TOP} y2={TOP + PLOT_H} stroke={T.text} strokeWidth={0.75} opacity={0.5} />

          {runs.map((r, i) => {
            const fill = LEVEL_COLOR[driftLevel(r.drift)].fill;
            const cy = y(r.drift);
            return (
              <g key={r.id}>
                <line x1={x(i)} x2={x(i)} y1={y(0)} y2={cy} stroke={fill} strokeWidth={2} opacity={i === active ? 1 : 0.55} />
                {/* The selected run has a dark ring, so the mark is more than a color. */}
                <circle cx={x(i)} cy={cy} r={i === active ? 6 : 4.5} fill={fill} stroke={i === active ? T.text : T.bg} strokeWidth={i === active ? 2 : 1} />
              </g>
            );
          })}

          <text x={Math.max(x(0), LEFT + LABEL_HALF)} y={H - 6} textAnchor="middle" fontSize={12} fill={T.muted}>
            {shortDay(runs[0].date)}
          </text>
          {last > 0 && (
            <text x={Math.min(x(last), W - LABEL_HALF)} y={H - 6} textAnchor="middle" fontSize={12} fill={T.muted}>
              {shortDay(runs[last].date)}
            </text>
          )}

          {/* The layer that reads the pointer: hover with a mouse, tap or drag on a phone. */}
          <rect x={LEFT} y={0} width={PLOT_W} height={H} fill="transparent" onPointerMove={pick} onPointerDown={pick} style={{ cursor: 'crosshair' }} />
        </svg>
      </div>

      <p aria-live="polite" style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.subtle, fontSize: 14, color: T.text, fontVariantNumeric: T.nums, overflowWrap: 'anywhere' }}>
        <span style={{ fontWeight: 700 }}>{longDay(run.date)}:</span> {fmtMi(run.mi)} mi, drift {fmtDrift(run.drift)}:{' '}
        <span style={{ fontWeight: 700, color: LEVEL_COLOR[driftLevel(run.drift)].text }}>{driftWord(run.drift)}</span>
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: LEVEL_COLOR.green.fill }} />
          Steady: under {DRIFT_OK}%
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: LEVEL_COLOR.amber.fill }} />
          Some fade: {DRIFT_OK} to {DRIFT_HIGH}%
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: LEVEL_COLOR.red.fill }} />
          A big fade: above {DRIFT_HIGH}%
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 16, height: 0, borderTop: `2px dashed ${T.lineField}` }} />
          {DRIFT_OK}% line
        </span>
      </div>
    </div>
  );
}

function runsLeft(n: number): string {
  return `${n} ${n === 1 ? 'run' : 'runs'} left.`;
}

export default function DriftCard({ details, loading, today }: { details: OsRunDetails | undefined; loading: boolean; today: string }) {
  const runs = driftRuns(details);
  const stopped = details?.stopped;
  const pending = Math.max(0, Math.round(Number(details?.pending) || 0));
  const busy = !stopped && (loading || pending > 0);
  const has = runs.length > 0;

  let status: string | null = null;
  if (stopped === 'no-strava') status = 'Strava is not connected. Connect Strava under Connections, and your long runs show up here.';
  else if (stopped === 'denied') status = 'Strava refused the request. Connect Strava again under Connections.';
  else if (stopped === 'limit') status = `Strava's hourly limit is reached. Try again in an hour.${has ? ' The chart shows the runs read so far.' : ''}`;
  else if (stopped === 'error') status = `Strava did not answer. Try again in a few minutes.${has ? ' The chart shows the runs read so far.' : ''}`;
  else if (busy) status = `Reading your long runs from Strava...${pending > 0 ? ` ${runsLeft(pending)}` : ''}`;
  else if (!details) status = 'Your long runs are not loaded yet. Sync Strava to fill this.';
  else if (!has) status = `No long run with heart rate yet. Run for ${DRIFT_MIN_MINUTES} minutes or more with a heart rate watch or strap, sync Strava, and it shows up here.`;

  const latest = has ? runs[runs.length - 1] : null;
  const mid = driftMedian(runs, 5);
  const trend = driftTrend(runs);
  const level = latest ? driftLevel(latest.drift) : 'unknown';
  const ago = latest ? agoText(latest.date, today) : '';

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px 10px' }}>
        <h2 style={cardTitle}>HEART RATE DRIFT</h2>
        {latest && (
          <span style={{ background: LEVEL_COLOR[level].tint, color: LEVEL_COLOR[level].text, padding: '6px 12px', borderRadius: T.radius, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' }}>
            Last long run: {driftWord(latest.drift)}
          </span>
        )}
      </div>

      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.muted }}>
        On a long steady run, your pace for each heartbeat should hold. When it drops more than about {DRIFT_OK}% from the first half to the second, your
        aerobic base (or your fuel, or the heat) is the limit.
      </p>

      {status && (
        <p role="status" style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: has ? T.muted : T.text, fontVariantNumeric: T.nums }}>
          {status}
        </p>
      )}

      {latest && (
        <>
          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: 0 }}>
            <Tile
              label="Latest drift"
              value={fmtDrift(latest.drift)}
              note={`${longDay(latest.date)}${ago ? ` (${ago})` : ''} · ${fmtMi(latest.mi)} mi`}
              noteColor={LEVEL_COLOR[level].text}
            />
            <Tile
              label={runs.length >= 5 ? 'Median, last 5' : `Median, last ${runs.length}`}
              value={mid === null ? '–' : fmtDrift(mid)}
              note={mid === null ? undefined : driftWord(mid)}
              noteColor={mid === null ? undefined : LEVEL_COLOR[driftLevel(mid)].text}
            />
            <Tile label="Runs measured" value={String(runs.length)} />
          </dl>

          <Chart runs={runs} />

          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.text, fontVariantNumeric: T.nums }}>
            {trend
              ? `Trend: your last 3 long runs have a median drift of ${fmtDrift(trend.recent)}, and the 3 before had ${fmtDrift(trend.before)}. ${
                  trend.direction === 'better'
                    ? 'That is better: you hold your pace for longer.'
                    : trend.direction === 'worse'
                      ? 'That is more fade than before. Look at heat, fuel and how hard the first half was.'
                      : 'That is about the same.'
                }`
              : `The trend shows after 6 measured long runs. You have ${runs.length}.`}
          </p>

          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted }}>
            Hills, heat, stops and walk breaks change this number, so compare runs that are alike. A run needs {DRIFT_MIN_MINUTES} minutes or more and a heart
            rate to get a number.
          </p>
        </>
      )}
    </section>
  );
}
