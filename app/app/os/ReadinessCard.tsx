'use client';

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { LoadSnapshot } from '@/lib/load-types';
import { READINESS_STATE_WORD, READINESS_WORD, missingNote, readinessLevel, readinessSeries, type ReadinessLevel } from '@/lib/os-readiness';
import type { OsRecoveryTrend, Readiness, ReadinessPart } from '@/lib/os-trends-types';
import { loadReady } from './load-view';
import { T, card, cardTitle, eyebrow } from './theme';

/** The card needs no CSS of its own: the page gives the focus ring, and nothing moves. */
export const CSS: string = '';

/** The days of the bar strip, today included. */
const STRIP_DAYS = 14;
/** The ring shows the newest day with a score, this many days back at most. An older score says nothing about today. */
const MAX_AGE_DAYS = 2;
const BAR_H = 56;
/** The height of the bar of a day with no score. */
const NO_SCORE_H = 4;

const RING = 124;
const STROKE = 11;
const RADIUS = (RING - STROKE) / 2;
const ROUND = 2 * Math.PI * RADIUS;

const LEVEL: Record<ReadinessLevel, { fill: string; text: string }> = {
  ready: { fill: T.green, text: T.greenText },
  steady: { fill: T.orange, text: T.orangeText },
  easy: { fill: T.red, text: T.redText },
};

// The words rate the part (good, fair, poor), not the value: a high resting heart rate is "poor".
const STATE: Record<ReadinessPart['state'], { word: string; fill: string; text: string }> = {
  good: { word: READINESS_STATE_WORD.good, fill: T.green, text: T.greenText },
  ok: { word: READINESS_STATE_WORD.ok, fill: T.orange, text: T.orangeText },
  low: { word: READINESS_STATE_WORD.low, fill: T.red, text: T.redText },
};

// Labels in UTC, so the server and the browser give the same text.
function longDay(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function monthDay(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return m && d ? `${Number(m)}/${Number(d)}` : ymd;
}

/** "72 out of 100, Ready", or the reason for no score. */
function scoreText(day: Readiness): string {
  const level = readinessLevel(day.score);
  if (level && day.score !== null) return `${day.score} out of 100, ${READINESS_WORD[level]}`;
  return day.parts.length ? 'no score, too little data' : 'no score, no data';
}

function Ring({ day }: { day: Readiness | null }) {
  const level = day ? readinessLevel(day.score) : null;
  const score = day && level ? Math.min(100, Math.max(0, day.score ?? 0)) : null;
  const color = level ? LEVEL[level] : null;
  return (
    <div
      role="img"
      aria-label={score !== null && level ? `Readiness ${score} out of 100: ${READINESS_WORD[level]}` : 'No readiness score'}
      style={{ position: 'relative', flex: 'none', width: RING, height: RING }}
    >
      <svg aria-hidden="true" width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} style={{ display: 'block' }}>
        <circle cx={RING / 2} cy={RING / 2} r={RADIUS} fill="none" stroke={T.line} strokeWidth={STROKE} />
        {score !== null && color && score > 0 && (
          <circle
            cx={RING / 2}
            cy={RING / 2}
            r={RADIUS}
            fill="none"
            stroke={color.fill}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={`${(score / 100) * ROUND} ${ROUND}`}
            // The arc starts at the top.
            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
          />
        )}
      </svg>
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontFamily: T.display, fontSize: 46, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>{score ?? '—'}</span>
        <span style={{ fontSize: 12, color: T.muted }}>{score === null ? 'no score' : 'of 100'}</span>
      </div>
    </div>
  );
}

function Parts({ parts }: { parts: ReadinessPart[] }) {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {parts.map((p) => {
        const state = STATE[p.state] ?? STATE.ok;
        return (
          <li key={p.key} style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
            <span aria-hidden="true" style={{ flex: 'none', width: 9, height: 9, borderRadius: '50%', background: state.fill }} />
            <span style={{ minWidth: 0, fontSize: 14, lineHeight: 1.4, overflowWrap: 'anywhere', fontVariantNumeric: T.nums }}>
              <span style={{ fontWeight: 700 }}>{p.label}:</span> <span style={{ fontWeight: 600, color: state.text }}>{state.word}</span>
              <span style={{ display: 'block', color: T.muted, fontSize: 13 }}>{p.text}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The scores of the last 14 days as bars. The pointer and the arrow keys pick a day; the line under the bars shows it in words. */
function Strip({ days, today }: { days: Readiness[]; today: string }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const last = days.length - 1;
  // The picked day is kept by its date: a refresh of the page can change the list of days.
  const [picked, setPicked] = useState<string | null>(null);
  const pickedIndex = picked ? days.findIndex((d) => d.date === picked) : -1;
  const active = pickedIndex >= 0 ? pickedIndex : last;
  const day = days[active];

  function pick(e: PointerEvent<HTMLDivElement>) {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    const index = Math.floor(((e.clientX - box.left) / box.width) * days.length);
    setPicked(days[Math.min(last, Math.max(0, index))].date);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? last : step ? Math.min(last, Math.max(0, active + step)) : -1;
    if (next < 0) return;
    e.preventDefault();
    setPicked(days[next].date);
  }

  const scored = days.filter((d) => d.score !== null).length;
  const parts = day.parts.map((p) => {
    const word = STATE[p.state]?.word;
    return word ? `${p.label}: ${word}` : p.label;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={eyebrow}>Last {days.length} days</span>
      <div
        ref={boxRef}
        tabIndex={0}
        role="group"
        aria-label={`Readiness by day for the last ${days.length} days, ${scored} with a score. Use the left and right arrow keys to read a day.`}
        onKeyDown={onKey}
        onPointerDown={pick}
        onPointerMove={(e) => {
          // A mouse reads on hover. A finger reads on tap, so a scroll of the page does not change the day.
          if (e.pointerType === 'mouse') pick(e);
        }}
        style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: BAR_H + 8, borderRadius: T.radiusSm, cursor: 'pointer', touchAction: 'pan-y' }}
      >
        {days.map((d, i) => {
          const level = readinessLevel(d.score);
          const height = level && d.score !== null ? Math.max(NO_SCORE_H + 2, Math.round((Math.min(100, Math.max(0, d.score)) / 100) * BAR_H)) : NO_SCORE_H;
          return (
            <div key={d.date} aria-hidden="true" style={{ flex: '1 1 0', minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 3 }}>
              <div style={{ height, borderRadius: 3, background: level ? LEVEL[level].fill : T.grey, opacity: i === active ? 1 : 0.7 }} />
              {/* The mark of the picked day: a line under the bar, so the fill is not the only sign. */}
              <div style={{ height: 3, borderRadius: 2, background: i === active ? T.text : 'transparent' }} />
            </div>
          );
        })}
      </div>
      <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: T.muted, fontVariantNumeric: T.nums }}>
        <span>{monthDay(days[0].date)}</span>
        <span>{days[last].date === today ? 'Today' : monthDay(days[last].date)}</span>
      </div>
      <p aria-live="polite" style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: T.muted, fontVariantNumeric: T.nums, overflowWrap: 'anywhere' }}>
        <span style={{ fontWeight: 700, color: T.text }}>{longDay(day.date)}:</span> {scoreText(day)}
        {parts.length > 0 && ` (${parts.join(', ')})`}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 13, color: T.muted }}>
        {(['ready', 'steady', 'easy'] as const).map((level) => (
          <span key={level} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span aria-hidden="true" style={{ width: 10, height: 10, background: LEVEL[level].fill }} />
            {level === 'ready' ? 'Ready, 70 or more' : level === 'steady' ? 'Take it steady, 40 to 69' : 'Go easy, under 40'}
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 10, height: NO_SCORE_H, background: T.grey }} />
          No score
        </span>
      </div>
    </div>
  );
}

const ESTIMATE = "This is the app's own estimate from your watch data and your training load. It is not Garmin's Training Readiness, and it is not a medical measure.";

/**
 * The readiness score: HRV, resting heart rate, sleep, Body Battery and training form in one number.
 * It works with no night data: the parts that the watch did not send stay out, and the card names them.
 */
export default function ReadinessCard({
  recovery,
  training,
  today,
}: {
  recovery: OsRecoveryTrend | undefined;
  training: LoadSnapshot | null | undefined;
  today: string;
}) {
  const points = recovery && Array.isArray(recovery.days) ? recovery.days : [];
  // In warm-up the model's form is not reliable, so it is not a part.
  const formReady = loadReady(training);
  const formByDate: Record<string, number> = {};
  if (formReady && Array.isArray(training?.days)) {
    for (const d of training.days) {
      if (d && typeof d.date === 'string' && typeof d.form === 'number' && Number.isFinite(d.form)) formByDate[d.date] = d.form;
    }
  }
  const days = readinessSeries(points, formByDate, STRIP_DAYS, today);
  // The newest day with a score. The morning often has too little data for today, so yesterday can stand in.
  const shown = [...days].slice(-(MAX_AGE_DAYS + 1)).reverse().find((d) => d.score !== null) ?? null;
  const anyScore = days.some((d) => d.score !== null);
  const level = shown ? readinessLevel(shown.score) : null;

  let empty = '';
  if (!recovery) empty = 'Your watch data is not here yet. If this stays, select Sync.';
  else if (!recovery.configured) empty = 'Connect Garmin under Connections to get a readiness score. It reads your resting heart rate, Body Battery, sleep and HRV.';
  else if (!anyScore) {
    empty = points.length
      ? 'Too little watch data for a score yet. A score needs two readings of a day, for example resting heart rate and Body Battery. Sync your watch with Garmin Connect, then select Sync.'
      : 'No watch data yet. Sync your watch with Garmin Connect, then select Sync.';
  }

  if (empty) {
    return (
      <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
        <h2 style={cardTitle}>READINESS</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, lineHeight: 1.45 }}>{empty}</p>
      </section>
    );
  }

  const note = shown ? missingNote(shown) : '';

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>READINESS</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, lineHeight: 1.45 }}>How ready your body is to train today, from 0 to 100. Higher is better.</p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '14px 18px' }}>
        <Ring day={shown} />
        <div style={{ flex: '1 1 160px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {shown && level ? (
            <>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 19, lineHeight: 1.2, color: LEVEL[level].text }}>{READINESS_WORD[level]}</p>
              {shown.date !== today && (
                <p style={{ margin: 0, fontSize: 13, color: T.muted }}>From {longDay(shown.date)}: today has too little data for a score yet.</p>
              )}
              <Parts parts={shown.parts} />
            </>
          ) : (
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.muted }}>
              No score for the last {MAX_AGE_DAYS + 1} days: your watch sent too little data. Sync your watch with Garmin Connect, then select Sync.
            </p>
          )}
        </div>
      </div>

      {note && (
        <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.subtle, fontSize: 13, lineHeight: 1.45, color: T.text }}>{note}</p>
      )}

      <Strip days={days} today={today} />

      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted }}>{ESTIMATE}</p>
    </section>
  );
}
