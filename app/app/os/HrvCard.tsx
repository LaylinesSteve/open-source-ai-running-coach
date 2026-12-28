'use client';

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { trendSlots, trendStats, type TrendSlot } from '@/lib/os-readiness';
import type { OsRecoveryTrend } from '@/lib/os-trends-types';
import { T, card, cardTitle } from './theme';

/** The card needs no CSS of its own: the page gives the focus ring. */
export const CSS: string = '';

/** The card needs this many nights with HRV for a line. */
const MIN_NIGHTS = 3;

// The viewBox is the width of the card on a 390 px phone, so the SVG text has its real size there.
const W = 312;
const H = 166;
const LEFT = 32;
const RIGHT = 6;
const TOP = 10;
const PLOT_H = 118;
const BASE = TOP + PLOT_H;
const PLOT_W = W - LEFT - RIGHT;
/** Half the width of a date label such as "12/21", with a margin. */
const LABEL_HALF = 18;
/** The most date labels under the chart. */
const MAX_LABELS = 5;

// Labels in UTC, so the server and the browser give the same text.
function dateOf(ymd: string): Date | null {
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function monthDay(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return m && d ? `${Number(m)}/${Number(d)}` : ymd;
}

export function longDay(ymd: string): string {
  const d = dateOf(ymd);
  return d ? d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : ymd;
}

/** "52", "52.4": one decimal at most. */
export function one(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export function Tile({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>
        {value}
        {unit && <span style={{ fontSize: 18, color: T.faint }}> {unit}</span>}
      </dd>
      {note && <dd style={{ margin: '4px 0 0', fontSize: 12, color: T.muted, overflowWrap: 'anywhere' }}>{note}</dd>}
    </div>
  );
}

/** The same section and title, with one muted sentence. */
export function EmptyCard({ title, text }: { title: string; text: string }) {
  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <h2 style={cardTitle}>{title}</h2>
      <p style={{ margin: 0, color: T.muted, fontSize: 14, lineHeight: 1.45 }}>{text}</p>
    </section>
  );
}

export const legendItem = { display: 'inline-flex', alignItems: 'center', gap: 6 } as const;

/**
 * A line of one reading for each day, with gaps where a day has no reading.
 * band: Garmin's range as a soft band. base: the athlete's normal as a dashed line. The slots hold both.
 * The pointer and the arrow keys pick a day with a reading. The line under the chart shows that day in words.
 */
export function TrendChart({
  slots,
  name,
  summary,
  reference,
}: {
  slots: TrendSlot[];
  /** "HRV", "Resting heart rate". */
  name: string;
  /** The text equivalent of the chart. */
  summary: string;
  reference: 'band' | 'base' | 'none';
}) {
  const titleId = useId();
  const descId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  // The days with a reading, as indexes of the slots.
  const filled = slots.flatMap((s, i) => (s.value === null ? [] : [i]));
  // The picked day is kept by its date: a refresh of the page can change the list of days.
  const [picked, setPicked] = useState<string | null>(null);
  if (!filled.length) return null;

  const pickedIndex = picked ? slots.findIndex((s) => s.date === picked && s.value !== null) : -1;
  const active = pickedIndex >= 0 ? pickedIndex : filled[filled.length - 1];
  const day = slots[active];

  // The axis holds the readings and the reference, with room above and below.
  const all: number[] = [];
  for (const s of slots) {
    if (s.value !== null) all.push(s.value);
    if (reference === 'band' && s.low !== undefined && s.high !== undefined) all.push(s.low, s.high);
    if (reference === 'base' && s.base !== undefined) all.push(s.base);
  }
  const low = Math.floor((Math.min(...all) - 2) / 5) * 5;
  let high = Math.ceil((Math.max(...all) + 2) / 5) * 5;
  // An even span, so the middle tick is a whole number.
  if ((high - low) % 10 !== 0) high += 5;
  if (high <= low) high = low + 10;

  const slot = PLOT_W / slots.length;
  const x = (i: number) => LEFT + slot * i + slot / 2;
  const y = (v: number) => BASE - ((v - low) / (high - low)) * PLOT_H;

  // One path, with a new start after each gap.
  let line = '';
  slots.forEach((s, i) => {
    if (s.value === null) return;
    const start = i === 0 || slots[i - 1].value === null;
    line += `${start ? 'M' : 'L'}${x(i).toFixed(1)} ${y(s.value).toFixed(1)} `;
  });
  // A reading with no neighbor has no line, so it gets a dot.
  const alone = filled.filter((i) => (i === 0 || slots[i - 1].value === null) && (i === slots.length - 1 || slots[i + 1].value === null));
  const care = filled.filter((i) => slots[i].care);

  const hasBand = reference === 'band' && slots.every((s) => s.low !== undefined && s.high !== undefined);
  const band = hasBand
    ? [
        `M${LEFT} ${y(slots[0].high as number).toFixed(1)}`,
        ...slots.map((s, i) => `L${x(i).toFixed(1)} ${y(s.high as number).toFixed(1)}`),
        `L${W - RIGHT} ${y(slots[slots.length - 1].high as number).toFixed(1)}`,
        `L${W - RIGHT} ${y(slots[slots.length - 1].low as number).toFixed(1)}`,
        ...slots.map((s, i) => `L${x(i).toFixed(1)} ${y(s.low as number).toFixed(1)}`).reverse(),
        `L${LEFT} ${y(slots[0].low as number).toFixed(1)}Z`,
      ].join(' ')
    : '';
  const hasBase = reference === 'base' && slots.every((s) => s.base !== undefined);
  const base = hasBase
    ? [
        `M${LEFT} ${y(slots[0].base as number).toFixed(1)}`,
        ...slots.map((s, i) => `L${x(i).toFixed(1)} ${y(s.base as number).toFixed(1)}`),
        `L${W - RIGHT} ${y(slots[slots.length - 1].base as number).toFixed(1)}`,
      ].join(' ')
    : '';

  const mondays = slots.map((s, i) => ({ date: s.date, i })).filter((t) => dateOf(t.date)?.getUTCDay() === 1);
  const every = Math.max(1, Math.ceil(mondays.length / MAX_LABELS));

  /** The day with a reading that is nearest to a slot index. */
  function nearest(index: number): number {
    return filled.reduce((best, i) => (Math.abs(i - index) < Math.abs(best - index) ? i : best), filled[0]);
  }

  function pick(e: PointerEvent<SVGRectElement>) {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    // The pointer position in viewBox units.
    const vx = ((e.clientX - box.left) / box.width) * W;
    setPicked(slots[nearest(Math.floor((vx - LEFT) / slot))].date);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const at = filled.indexOf(active);
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? filled.length - 1 : step ? Math.min(filled.length - 1, Math.max(0, at + step)) : -1;
    if (next < 0) return;
    e.preventDefault();
    setPicked(slots[filled[next]].date);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        tabIndex={0}
        role="group"
        aria-label={`${name} by day. Use the left and right arrow keys to read a day.`}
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
          <title id={titleId}>{`${name} for the last ${slots.length} days`}</title>
          <desc id={descId}>{summary}</desc>

          {band && <path d={band} fill={T.greenTint} stroke={T.greenLine} strokeWidth={1} />}

          {[low, (low + high) / 2, high].map((v) => (
            <g key={v}>
              <line x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} stroke={v === low ? T.lineStrong : T.line} strokeWidth={1} opacity={band && v !== low ? 0.6 : 1} />
              <text x={LEFT - 5} y={y(v) + 4} textAnchor="end" fontSize={12} fill={T.muted}>
                {v}
              </text>
            </g>
          ))}

          {mondays.map((t, n) => (
            <g key={t.date}>
              <line x1={x(t.i)} x2={x(t.i)} y1={BASE} y2={BASE + 4} stroke={T.lineStrong} strokeWidth={1} />
              {(mondays.length - 1 - n) % every === 0 && (
                <text x={Math.max(LEFT + LABEL_HALF - 12, Math.min(x(t.i), W - LABEL_HALF))} y={BASE + 17} textAnchor="middle" fontSize={12} fill={T.muted}>
                  {monthDay(t.date)}
                </text>
              )}
            </g>
          ))}

          {base && <path d={base} fill="none" stroke={T.lineField} strokeWidth={1.5} strokeDasharray="4 3" strokeLinejoin="round" />}
          <path d={line} fill="none" stroke={T.text} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {alone.map((i) => (
            <circle key={`alone-${slots[i].date}`} cx={x(i)} cy={y(slots[i].value as number)} r={1.8} fill={T.text} />
          ))}
          {care.map((i) => (
            <circle key={`care-${slots[i].date}`} cx={x(i)} cy={y(slots[i].value as number)} r={2.6} fill={T.orange} stroke={T.bg} strokeWidth={0.8} />
          ))}

          <line x1={x(active)} x2={x(active)} y1={TOP} y2={BASE} stroke={T.text} strokeWidth={0.75} opacity={0.5} />
          <circle cx={x(active)} cy={y(day.value as number)} r={3.5} fill={T.text} stroke={T.bg} strokeWidth={1} />

          {/* The layer that reads the pointer: hover with a mouse, tap or drag on a phone. */}
          <rect x={LEFT} y={TOP} width={PLOT_W} height={BASE - TOP} fill="transparent" onPointerMove={pick} onPointerDown={pick} style={{ cursor: 'crosshair' }} />
        </svg>
      </div>

      <p aria-live="polite" style={{ margin: 0, fontSize: 13, color: T.muted, fontVariantNumeric: T.nums, overflowWrap: 'anywhere' }}>
        <span style={{ fontWeight: 700, color: T.text }}>{longDay(day.date)}:</span> {day.text}
        {day.care && <span style={{ fontWeight: 600, color: T.orangeText }}> · take care</span>}
      </p>
    </div>
  );
}

export function Legend({ children }: { children: ReactNode }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>{children}</div>;
}

/** Nightly HRV for up to 90 days, against Garmin's balanced range or the athlete's own normal. */
export default function HrvCard({ recovery, today }: { recovery: OsRecoveryTrend | undefined; today: string }) {
  const title = 'HRV';
  if (!recovery) return <EmptyCard title={title} text="Your watch data is not here yet. If this stays, select Sync." />;
  if (!recovery.configured) return <EmptyCard title={title} text="Connect Garmin under Connections, and your nightly HRV shows here." />;

  const slots = trendSlots(Array.isArray(recovery.days) ? recovery.days : [], today, 'hrv');
  const stats = trendStats(slots);
  if (stats.count < MIN_NIGHTS || !stats.latest) {
    return (
      <EmptyCard
        title={title}
        text={
          stats.count
            ? `HRV needs the watch worn at night. Your watch has ${stats.count} ${stats.count === 1 ? 'night' : 'nights'} so far: wear it for ${MIN_NIGHTS} nights or more, and the line shows here.`
            : 'HRV needs the watch worn at night. Wear it to bed for a few nights, then select Sync.'
        }
      />
    );
  }

  const newest = slots.find((s) => s.date === stats.latest?.date) as TrendSlot;
  const hasRange = slots.some((s) => s.low !== undefined && s.high !== undefined);
  const hasBase = slots.some((s) => s.base !== undefined);
  const reference = hasRange ? 'band' : hasBase ? 'base' : 'none';
  const isToday = stats.latest.date === today;
  const normal =
    reference === 'band'
      ? { value: `${Math.round(newest.low as number)}-${Math.round(newest.high as number)}`, note: "Garmin's balanced range" }
      : reference === 'base'
        ? { value: one(newest.base as number), note: 'middle of your last 28 days' }
        : { value: '—', note: 'needs 7 nights' };
  const summary = `From ${longDay(slots[0].date)} to ${longDay(slots[slots.length - 1].date)}, ${stats.count} nights have a reading. The newest, ${longDay(newest.date)}: ${newest.text}.${
    stats.avg7 !== null ? ` The 7-day average is ${one(stats.avg7)} ms.` : ''
  }`;

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>{title}</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, lineHeight: 1.45 }}>
          Heart rate variability: the small changes in time between heartbeats while you sleep. Higher than your normal is a sign of good recovery.
        </p>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: 0 }}>
        <Tile label={isToday ? 'Last night' : 'Newest night'} value={String(Math.round(stats.latest.value))} unit="ms" note={isToday ? undefined : longDay(stats.latest.date)} />
        <Tile
          label="7-day average"
          value={stats.avg7 === null ? '—' : one(stats.avg7)}
          unit={stats.avg7 === null ? undefined : 'ms'}
          note={stats.n7 === 7 ? undefined : `${stats.n7} of 7 nights`}
        />
        <Tile label="Your normal" value={normal.value} unit={reference === 'none' ? undefined : 'ms'} note={normal.note} />
      </dl>
      <TrendChart slots={slots} name="HRV" summary={summary} reference={reference} />
      <Legend>
        <span style={legendItem}>
          <span aria-hidden="true" style={{ width: 16, height: 3, background: T.text }} />
          Nightly HRV
        </span>
        {reference === 'band' && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ width: 14, height: 10, boxSizing: 'border-box', background: T.greenTint, border: `1px solid ${T.greenLine}` }} />
            Garmin&apos;s balanced range
          </span>
        )}
        {reference === 'base' && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ width: 16, height: 0, borderTop: `2px dashed ${T.lineField}` }} />
            Your normal (dashed)
          </span>
        )}
        {slots.some((s) => s.care) && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: T.orange }} />
            {reference === 'band' ? 'Under your balanced range: take care' : 'Clearly under your normal: take care'}
          </span>
        )}
      </Legend>
      {stats.count < slots.length && (
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted }}>
          A gap in the line is a night with no reading. HRV needs the watch worn at night.
        </p>
      )}
    </section>
  );
}
