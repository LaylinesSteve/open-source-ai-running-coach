'use client';

import type { WeekLoad } from '@/lib/os-types';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const NUMS = 'lining-nums tabular-nums';

const SERIES = [
  { key: 'runSec', label: 'Run', color: '#e85d04' },
  { key: 'gymSec', label: 'Gym', color: '#3987e5' },
  { key: 'strengthSec', label: 'Strength', color: '#22c55e' },
  { key: 'otherSec', label: 'Other', color: '#737373' },
] as const;

// The viewBox is near a phone's width, so the SVG text keeps a readable size there.
const W = 340;
const H = 184;
const LEFT = 26;
const RIGHT = 4;
const TOP = 22;
const PLOT_H = 130;
const BASE = TOP + PLOT_H;

function stackSec(week: WeekLoad): number {
  return SERIES.reduce((sum, s) => sum + Math.max(0, week[s.key] || 0), 0);
}

/** The top of the axis: a round number of hours at or above the tallest bar. */
function axisMax(hours: number): number {
  if (hours <= 0) return 4;
  for (const step of [1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 30, 40]) {
    if (hours <= step) return step;
  }
  return Math.ceil(hours / 10) * 10;
}

function monthDay(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return `${Number(m)}/${Number(d)}`;
}

function fmtHours(sec: number): string {
  return (sec / 3600).toFixed(1);
}

function Tile({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div style={{ minWidth: 0, background: '#0f0f0f', borderRadius: 6, padding: '10px 12px' }}>
      <dt style={{ fontSize: '0.72rem', color: '#a3a3a3' }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: DISPLAY_FONT, fontSize: '1.6rem', lineHeight: 1.1, fontVariantNumeric: NUMS }}>
        {value}
        {unit && <span style={{ fontSize: '0.9rem', color: '#a3a3a3' }}> {unit}</span>}
      </dd>
    </div>
  );
}

export default function LoadChart({ load }: { load: WeekLoad[] }) {
  const current = load.length > 0 ? load[load.length - 1] : undefined;
  const totals = load.map(stackSec);
  const empty = totals.every((t) => t === 0);
  const maxHours = axisMax(Math.max(0, ...totals) / 3600);
  const slot = (W - LEFT - RIGHT) / Math.max(1, load.length);
  const barW = Math.min(24, slot * 0.6);
  const y = (hours: number) => BASE - (hours / maxHours) * PLOT_H;

  const currentSec = current ? stackSec(current) : 0;
  const earlier = totals.slice(0, -1);
  const earlierAvg = earlier.length > 0 ? earlier.reduce((a, b) => a + b, 0) / earlier.length : 0;
  let trend = '';
  if (earlier.length > 0 && earlierAvg > 0) {
    const ratio = currentSec / earlierAvg;
    const word = ratio > 1.1 ? 'above' : ratio < 0.9 ? 'below' : 'close to';
    trend = ` That is ${word} the average of ${fmtHours(earlierAvg)} hours for the earlier weeks.`;
  }
  const summary = empty
    ? 'Training hours by week. No training logged yet.'
    : `Training hours for the last ${load.length} weeks, stacked by run, gym, strength and other. This week so far: ${fmtHours(currentSec)} hours, ${(current?.runMi ?? 0).toFixed(1)} run miles and ${current?.gymSessions ?? 0} gym classes.${trend}`;

  return (
    <section style={{ background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontWeight: 400, fontSize: '1.4rem', letterSpacing: '0.03em' }}>LOAD · 8 WEEKS</h2>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: 0 }}>
        <Tile label="Run this week" value={(current?.runMi ?? 0).toFixed(1)} unit="mi" />
        <Tile label="Gym classes" value={String(current?.gymSessions ?? 0)} />
        <Tile label="Total time" value={fmtHours(currentSec)} unit="hr" />
      </dl>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} style={{ width: '100%', height: 'auto', display: 'block', fontVariantNumeric: NUMS }}>
        {[0, maxHours / 2, maxHours].map((h) => (
          <g key={h}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(h)} y2={y(h)} stroke={h === 0 ? '#525252' : '#262626'} strokeWidth={1} />
            <text x={LEFT - 5} y={y(h) + 3} textAnchor="end" fontSize={9} fill="#737373">
              {h}
              {h === maxHours ? 'h' : ''}
            </text>
          </g>
        ))}
        {load.map((week, i) => {
          const cx = LEFT + slot * i + slot / 2;
          const isCurrent = i === load.length - 1;
          let top = BASE;
          return (
            <g key={week.weekStart}>
              {SERIES.map((s) => {
                const h = (Math.max(0, week[s.key] || 0) / 3600 / maxHours) * PLOT_H;
                if (h <= 0) return null;
                top -= h;
                return <rect key={s.key} x={cx - barW / 2} y={top} width={barW} height={h} fill={s.color} />;
              })}
              {week.runMi > 0 && (
                <text x={cx} y={top - 5} textAnchor="middle" fontSize={9.5} fill="#f5f5f5">
                  {Math.round(week.runMi)}
                </text>
              )}
              <text x={cx} y={BASE + 14} textAnchor="middle" fontSize={9} fill={isCurrent ? '#f5f5f5' : '#a3a3a3'}>
                {monthDay(week.weekStart)}
              </text>
              {week.gymSessions > 0 && (
                <text x={cx} y={BASE + 27} textAnchor="middle" fontSize={8.5} fill="#3987e5">
                  {week.gymSessions} gym
                </text>
              )}
            </g>
          );
        })}
        {empty && (
          <text x={LEFT + (W - LEFT - RIGHT) / 2} y={TOP + PLOT_H / 2} textAnchor="middle" fontSize={11} fill="#a3a3a3">
            No training logged yet
          </text>
        )}
      </svg>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: '0.78rem', color: '#a3a3a3' }}>
        {SERIES.map((s) => (
          <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <p style={{ margin: 0, fontSize: '0.75rem', color: '#737373' }}>
        Bars show training hours. The number above each bar is run miles; weeks start on Monday.
      </p>
    </section>
  );
}
