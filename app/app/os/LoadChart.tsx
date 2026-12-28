'use client';

import type { WeekLoad } from '@/lib/os-types';
import { SERIES_COLOR, T, card, cardTitle } from './theme';

const SERIES = [
  { key: 'runSec', label: 'Run', color: SERIES_COLOR.run },
  { key: 'gymSec', label: 'Gym', color: SERIES_COLOR.gym },
  { key: 'strengthSec', label: 'Strength', color: SERIES_COLOR.strength },
  { key: 'otherSec', label: 'Other', color: SERIES_COLOR.other },
] as const;

// The viewBox is the width of the card on a 390 px phone, so the SVG text has its real size there.
const W = 312;
const H = 172;
const LEFT = 28;
const RIGHT = 2;
const TOP = 24;
const PLOT_H = 124;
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
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>
        {value}
        {unit && <span style={{ fontSize: 18, color: T.faint }}> {unit}</span>}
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
  const barW = Math.min(24, slot * 0.62);
  /** The gym part must be this high to hold the number of classes. */
  const GYM_LABEL_MIN = 14;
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
    : `Training hours for the last ${load.length} weeks, stacked by run, gym, strength and other. Gym classes by week: ${load.map((w) => w.gymSessions || 0).join(', ')}. This week so far: ${fmtHours(currentSec)} hours, ${(current?.runMi ?? 0).toFixed(1)} run miles and ${current?.gymSessions ?? 0} gym classes.${trend}`;

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 style={cardTitle}>LOAD · 8 WEEKS</h2>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} style={{ width: '100%', height: 'auto', display: 'block', fontVariantNumeric: T.nums }}>
        {[0, maxHours / 2, maxHours].map((h) => (
          <g key={h}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(h)} y2={y(h)} stroke={h === 0 ? T.lineStrong : T.line} strokeWidth={1} />
            <text x={LEFT - 5} y={y(h) + 4} textAnchor="end" fontSize={12} fill={T.muted}>
              {h}
              {h === maxHours ? 'h' : ''}
            </text>
          </g>
        ))}
        {load.map((week, i) => {
          const cx = LEFT + slot * i + slot / 2;
          const isCurrent = i === load.length - 1;
          let top = BASE;
          // The middle of the gym part, when it is high enough for the number of classes.
          let gymMid: number | null = null;
          // The month shows on the first week and when it changes, so the dates do not touch.
          const month = week.weekStart.slice(5, 7);
          const date = i === 0 || load[i - 1].weekStart.slice(5, 7) !== month ? monthDay(week.weekStart) : String(Number(week.weekStart.slice(8, 10)));
          return (
            <g key={week.weekStart}>
              {SERIES.map((s) => {
                const h = (Math.max(0, week[s.key] || 0) / 3600 / maxHours) * PLOT_H;
                if (h <= 0) return null;
                top -= h;
                // A 1 px gap between the parts of a bar, so the parts differ by more than color.
                const partH = h > 2 ? h - 1 : h;
                if (s.key === 'gymSec' && partH >= GYM_LABEL_MIN) gymMid = top + partH / 2;
                // "Other" is an outline with a white middle: gym (green) is directly below it, and the two fills look alike.
                if (s.key === 'otherSec' && partH >= 4) {
                  return <rect key={s.key} x={cx - barW / 2 + 0.75} y={top + 0.75} width={barW - 1.5} height={partH - 1.5} fill={T.bg} stroke={s.color} strokeWidth={1.5} />;
                }
                return <rect key={s.key} x={cx - barW / 2} y={top} width={barW} height={partH} fill={s.color} />;
              })}
              {week.runMi > 0 && (
                <text x={cx} y={top - 5} textAnchor="middle" fontSize={12} fontWeight={600} fill={T.text}>
                  {Math.round(week.runMi)}
                </text>
              )}
              <text x={cx} y={BASE + 15} textAnchor="middle" fontSize={12} fontWeight={isCurrent ? 700 : 400} fill={isCurrent ? T.text : T.muted}>
                {date}
              </text>
              {/* The number of gym classes, inside the gym part of the bar. Dark text: white on this green is hard to read. */}
              {week.gymSessions > 0 && gymMid !== null && (
                <text x={cx} y={gymMid + 4} textAnchor="middle" fontSize={12} fontWeight={700} fill={T.text}>
                  {week.gymSessions}
                </text>
              )}
            </g>
          );
        })}
        {empty && (
          <text x={LEFT + (W - LEFT - RIGHT) / 2} y={TOP + PLOT_H / 2} textAnchor="middle" fontSize={13} fill={T.muted}>
            No training logged yet
          </text>
        )}
      </svg>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>
        {SERIES.map((s) => (
          <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span
              aria-hidden="true"
              style={{ width: 10, height: 10, boxSizing: 'border-box', background: s.key === 'otherSec' ? T.bg : s.color, border: s.key === 'otherSec' ? `2px solid ${s.color}` : undefined }}
            />
            {s.label}
            {s.key === 'otherSec' && ' (outline)'}
          </span>
        ))}
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: 0, paddingTop: 4 }}>
        <Tile label="Run this week" value={(current?.runMi ?? 0).toFixed(1)} unit="mi" />
        <Tile label="Gym classes" value={String(current?.gymSessions ?? 0)} />
        <Tile label="Total time" value={fmtHours(currentSec)} unit="hr" />
      </dl>
      <p style={{ margin: 0, fontSize: 12, color: T.muted }}>
        Bars show training hours. The number above a bar is run miles, and the number in the green part is gym classes.
      </p>
    </section>
  );
}
