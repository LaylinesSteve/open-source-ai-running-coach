'use client';

import { useMemo, useState, type KeyboardEvent } from 'react';
import type { OsYear } from '@/lib/os-trends-types';
import {
  GHOST_WINDOW_DAYS,
  buildGhost,
  clock,
  ghostHeadline,
  ghostHrNote,
  ghostNeedle,
  ghostRunLine,
  ghostSummary,
  type GhostDistanceKey,
  type GhostOptionKey,
} from '@/lib/os-ghost';
import { T, card, cardTitle } from './theme';

/** CSS of the card. The page adds it to its own rules. */
export const CSS = `
  .os-ghost-btn {
    min-height: ${T.tap}px; padding: 0 12px; border-radius: ${T.radiusSm}px; border: 1px solid ${T.lineStrong};
    background: ${T.bg}; color: ${T.text}; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; flex: 1 1 auto;
  }
  .os-ghost-btn:hover:not(:disabled) { background: ${T.subtle}; }
  /* The picked choice: a grey fill, a dark frame and bold text, so colour is not the only mark. */
  .os-ghost-btn[aria-pressed="true"] { background: ${T.subtle}; border-color: ${T.lineField}; box-shadow: inset 0 0 0 1.5px ${T.lineField}; font-weight: 700; }
  .os-ghost-btn:disabled { color: ${T.muted}; opacity: 0.5; cursor: not-allowed; text-decoration: line-through; }
  .os-ghost-needle { transition: transform 350ms ease; }
  @media (prefers-reduced-motion: reduce) {
    .os-ghost-needle { transition: none; }
  }
`;

// The viewBox is the width of the card on a 390 px phone, so the SVG text has its real size there.
const W = 312;
const H = 168;
const CX = W / 2;
const CY = 136;
const R = 96;
const BAND = 16;

/** A point on the gauge: share -1 (left end, behind) to 1 (right end, ahead), at a radius. */
function at(share: number, radius: number): [number, number] {
  const a = (share * Math.PI) / 2;
  return [CX + radius * Math.sin(a), CY - radius * Math.cos(a)];
}

function arc(from: number, to: number): string {
  const [x1, y1] = at(from, R);
  const [x2, y2] = at(to, R);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${R} ${R} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>{value}</dd>
      {note && <dd style={{ margin: '4px 0 0', fontSize: 13, color: T.muted, overflowWrap: 'anywhere' }}>{note}</dd>}
    </div>
  );
}

/** The left and right arrow keys move to the next choice that has data, and pick it. */
function onArrows(e: KeyboardEvent<HTMLDivElement>) {
  const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
  if (!step) return;
  const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = buttons[index + step];
  if (index < 0 || !next) return;
  e.preventDefault();
  next.focus();
  next.click();
}

const row = { display: 'flex', flexWrap: 'wrap', gap: 6 } as const;
const weeks = Math.round(GHOST_WINDOW_DAYS / 7);

/**
 * Ghost run: the fastest training run near a distance in the last weeks, against the same from months ago.
 * A needle gauge shows the gap: the green side is ahead, the orange side is behind.
 */
export default function GhostCard({ year, today }: { year: OsYear | undefined; today: string }) {
  const result = useMemo(() => buildGhost(year, today), [year, today]);
  const [pickedDistance, setPickedDistance] = useState<GhostDistanceKey | null>(null);
  const [pickedOption, setPickedOption] = useState<GhostOptionKey | null>(null);

  // A pick stays only while it has data: a refresh of the page can change the runs.
  const distance = result.distances.find((d) => d.key === pickedDistance && d.hasData) ?? result.distances.find((d) => d.hasData);
  const compare = distance ? distance.options.find((o) => o.option === pickedOption && o.ghost) ?? distance.options.find((o) => o.ghost) : undefined;

  if (!distance || !compare || !distance.now || !compare.ghost || compare.diffSec === null) {
    return (
      <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
        <h2 style={cardTitle}>GHOST RUN</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>
          {year
            ? `No two runs to compare yet. This card needs a run near a 5K, a 10K, a half marathon or 15 miles in the last ${weeks} weeks, and one from earlier in the year. Sync Strava to fill this.`
            : 'Your runs are not here yet. Sync Strava, and this card shows you against yourself of months ago.'}
        </p>
      </section>
    );
  }

  const now = distance.now;
  const ghost = compare.ghost;
  const diff = compare.diffSec;
  const headline = ghostHeadline(distance, compare);
  const summary = ghostSummary(distance, compare);
  const share = ghostNeedle(diff, distance.scale);
  const bothHr = !!now.hr && !!ghost.hr;
  const hrNote = ghostHrNote(now, ghost);
  const state = Math.round(diff) === 0 ? 'level' : diff < 0 ? 'ahead' : 'behind';
  const stateColor = state === 'ahead' ? T.greenText : state === 'behind' ? T.orangeText : T.text;
  const offScale = Math.abs(diff) > distance.scale;
  const unit = distance.byPace ? ' per mile' : '';
  const value = (pace: number, scaledSec: number) => (distance.byPace ? clock(pace) : clock(scaledSec));
  const [tipX, tipY] = at(0, R - BAND / 2 - 6);

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>GHOST RUN</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, overflowWrap: 'anywhere' }}>
          You of the last {weeks} weeks against you of months ago, at the same distance. Each side is your fastest training run near this distance.
        </p>
      </div>

      <div role="group" aria-label="Distance" onKeyDown={onArrows} style={row}>
        {result.distances.map((d) => (
          <button
            key={d.key}
            type="button"
            className="os-ghost-btn"
            aria-pressed={d.key === distance.key}
            disabled={!d.hasData}
            aria-label={d.hasData ? d.label : `${d.label}, no runs to compare yet`}
            title={d.hasData ? undefined : 'No runs to compare yet'}
            onClick={() => setPickedDistance(d.key)}
          >
            {d.label}
          </button>
        ))}
      </div>
      <div role="group" aria-label="Compare with" onKeyDown={onArrows} style={row}>
        {distance.options.map((o) => (
          <button
            key={o.option}
            type="button"
            className="os-ghost-btn"
            aria-pressed={o.option === compare.option}
            disabled={!o.ghost}
            aria-label={o.ghost ? o.label : `${o.label}, no run near this distance then`}
            title={o.ghost ? undefined : 'No run near this distance then'}
            onClick={() => setPickedOption(o.option)}
          >
            {o.label}
          </button>
        ))}
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} style={{ width: '100%', maxWidth: 420, height: 'auto', display: 'block', alignSelf: 'center', fontVariantNumeric: T.nums }}>
        <path d={arc(-1, 0)} fill="none" stroke={T.orange} strokeWidth={BAND} />
        <path d={arc(0, 1)} fill="none" stroke={T.green} strokeWidth={BAND} />
        {[-1, -0.5, 0, 0.5, 1].map((s) => {
          const [x1, y1] = at(s, R + BAND / 2 + 2);
          const [x2, y2] = at(s, R + BAND / 2 + (s === 0 ? 9 : 6));
          return <line key={s} x1={x1} y1={y1} x2={x2} y2={y2} stroke={T.lineField} strokeWidth={s === 0 ? 2 : 1} />;
        })}
        <text x={CX} y={CY - R - BAND / 2 - 14} textAnchor="middle" fontSize={12} fill={T.muted}>
          Level
        </text>
        <text x={CX - R - BAND / 2} y={CY + 18} textAnchor="start" fontSize={12} fontWeight={600} fill={T.orangeText}>
          {clock(distance.scale)}{distance.byPace ? "/mi" : ""} behind
        </text>
        <text x={CX + R + BAND / 2} y={CY + 18} textAnchor="end" fontSize={12} fontWeight={600} fill={T.greenText}>
          {clock(distance.scale)}{distance.byPace ? "/mi" : ""} ahead
        </text>
        <g className="os-ghost-needle" style={{ transform: `rotate(${(share * 90).toFixed(1)}deg)`, transformOrigin: `${CX}px ${CY}px` }}>
          <line x1={CX} y1={CY} x2={tipX} y2={tipY} stroke={T.text} strokeWidth={3} strokeLinecap="round" />
        </g>
        <circle cx={CX} cy={CY} r={7} fill={T.text} />
      </svg>

      <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'center' }}>
        <p style={{ margin: 0, fontFamily: T.display, fontSize: 30, lineHeight: 1.1, color: stateColor, fontVariantNumeric: T.nums, overflowWrap: 'anywhere' }}>{headline}</p>
        <p style={{ margin: 0, fontSize: 13, color: T.muted }}>
          {distance.byPace ? `Runs of 15 miles or more, by pace per mile.` : `Times for an exact ${distance.name}, worked out from runs near that distance.`}
          {offScale ? ` The gap is larger than the gauge shows (${clock(distance.scale)}${unit}).` : ''}
        </p>
      </div>

      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14, margin: 0 }}>
        <Tile label={`Now${unit}`} value={value(now.pace, now.scaledSec)} note={ghostRunLine(distance, now, bothHr)} />
        <Tile label={`${compare.label}${unit}`} value={value(ghost.pace, ghost.scaledSec)} note={ghostRunLine(distance, ghost, bothHr)} />
      </dl>

      {hrNote && (
        <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.orangeTint, fontSize: 14, lineHeight: 1.45, color: T.text }}>{hrNote}</p>
      )}

      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted }}>
        These are training runs, not races, so the effort can differ from day to day.
        {distance.byPace ? '' : ' A run a little short or long still counts, and its time is adjusted to the exact distance.'}
        {compare.option === 'best' ? ` "Your best" is your fastest training run near this distance this year, before the last ${weeks} weeks.` : ''} Greyed-out choices have
        no run to compare yet.
      </p>
    </section>
  );
}
