'use client';

import type { EntryKind } from '@/lib/os-types';
import { SPORT_SPLIT_DAYS, type OsYear } from '@/lib/os-trends-types';
import { addDays, fmtHours, fmtPct, shortDay, sportSentence, sportView, type SportRow } from '@/lib/os-run-view';
import { SERIES_COLOR, T, card, cardTitle } from './theme';

/** CSS of the card. It needs no rules of its own. */
export const CSS: string = '';

/** Run, gym and strength are fills. Ride, walk and other are outlines, as "Other" is in the weekly load chart. */
const FILL: Record<EntryKind, string> = {
  run: SERIES_COLOR.run,
  gym: SERIES_COLOR.gym,
  strength: SERIES_COLOR.strength,
  ride: SERIES_COLOR.other,
  walk: SERIES_COLOR.other,
  other: SERIES_COLOR.other,
};
const isOutline = (kind: EntryKind) => kind === 'ride' || kind === 'walk' || kind === 'other';

// The donut has a fixed size in px, so its text keeps its real size on every screen.
const SIZE = 136;
const R = 52;
const RING = 18;
const LINE = 1.5;
const C = 2 * Math.PI * R;
/** The gap between two parts, along the ring. */
const GAP = 2;

function Donut({ rows, total, label }: { rows: SportRow[]; total: string; label: string }) {
  const gap = rows.length > 1 ? GAP : 0;
  return (
    <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={label} style={{ display: 'block', flex: '0 0 auto', fontVariantNumeric: T.nums }}>
      <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} fill="none">
        {rows.map((r) => {
          const len = Math.max(0.75, r.share * C - gap);
          const from = r.start * C + gap / 2;
          const arc = (width: number, color: string, inset: number) => (
            <circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              stroke={color}
              strokeWidth={width}
              strokeDasharray={`${Math.max(0.01, len - 2 * inset)} ${C}`}
              strokeDashoffset={-(from + inset)}
            />
          );
          return (
            <g key={r.kind}>
              {arc(RING, FILL[r.kind], 0)}
              {/* An outline part: a white middle on the grey part. A very short part stays a full grey mark. */}
              {isOutline(r.kind) && len > 4 * LINE && arc(RING - 2 * LINE, T.bg, LINE)}
            </g>
          );
        })}
      </g>
      <text x={SIZE / 2} y={SIZE / 2 + 6} textAnchor="middle" fontFamily={T.display} fontSize={32} fill={T.text}>
        {total}
      </text>
      <text x={SIZE / 2} y={SIZE / 2 + 22} textAnchor="middle" fontSize={12} fill={T.muted}>
        hours
      </text>
    </svg>
  );
}

export default function SportSplitCard({ year, today }: { year: OsYear | undefined; today: string }) {
  const view = sportView(year);
  const to = year?.to || today;
  const from = addDays(to, -(SPORT_SPLIT_DAYS - 1));
  const total = fmtHours(view.totalSec);
  const label = `Training time by sport over the last ${SPORT_SPLIT_DAYS} days: ${total} hours in total. ${view.rows
    .map((r) => `${r.label} ${fmtHours(r.sec)} hours, ${fmtPct(r)}`)
    .join('. ')}.`;

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <h2 style={cardTitle}>SPORT MIX · {SPORT_SPLIT_DAYS} DAYS</h2>

      {!year ? (
        <p role="status" style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.muted }}>
          Reading your training log...
        </p>
      ) : view.rows.length === 0 ? (
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.text }}>
          No training in the last {SPORT_SPLIT_DAYS} days yet. Sync Strava or log a session, and your mix of sports shows up here.
        </p>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.muted, fontVariantNumeric: T.nums }}>
            Where your training time went, from {shortDay(from)} to {shortDay(to)}.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 20px' }}>
            <Donut rows={view.rows} total={total} label={label} />
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, flex: '1 1 150px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8, fontVariantNumeric: T.nums }}>
              {view.rows.map((r) => (
                <li key={r.kind} style={{ display: 'grid', gridTemplateColumns: '12px minmax(0, 1fr) auto 44px', alignItems: 'center', gap: 8, fontSize: 14 }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: 12,
                      height: 12,
                      boxSizing: 'border-box',
                      borderRadius: 3,
                      background: isOutline(r.kind) ? T.bg : FILL[r.kind],
                      border: isOutline(r.kind) ? `2px solid ${FILL[r.kind]}` : undefined,
                    }}
                  />
                  <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{r.label}</span>
                  <span style={{ color: T.muted, whiteSpace: 'nowrap' }}>{fmtHours(r.sec)} hr</span>
                  <span style={{ fontWeight: 700, textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtPct(r)}</span>
                </li>
              ))}
            </ul>
          </div>

          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.text }}>{sportSentence(view)}</p>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted }}>
            Run is orange, gym is green and strength is dark grey. Ride, walk and other sports are grey outlines; the list has their names.
          </p>
        </>
      )}
    </section>
  );
}
