'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { YEAR_DAYS, type OsYear } from '@/lib/os-trends-types';
import {
  DROP_MIN_WEEKS,
  RHYTHM_MIN_WEEKS,
  STEADY_MIN_WEEKS,
  dayNum,
  longDayIn,
  monthLongIn,
  monthTicks,
  newEndPin,
  one,
  pinOnResize,
  pinOnScroll,
  runRhythm,
  shortDayIn,
  windowWords,
  type RunSpan,
  type WaveRun,
} from '@/lib/os-rhythm';
import { SERIES_COLOR, T, card, cardTitle } from './theme';

/** The smallest width of one day. The window is wider than a phone, so the wave scrolls sideways there. */
const DAY_W = 2.8;
const PLOT_H = 150;
/** The strip under the wave with the steady blocks and the drop-offs. */
const BAND_H = 22;
const BAR_W = 2;

/** CSS of the wave. The page adds it to its own rules. */
export const CSS = `
  .os-runwave-plot { cursor: pointer; border-radius: 4px; }
  .os-runwave-plot:focus-visible { outline: 2px solid ${T.text}; outline-offset: 2px; }
`;

function Tile({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>
        {value}
        {unit && <span style={{ fontSize: 18, color: T.faint }}> {unit}</span>}
      </dd>
      {note && <dd style={{ margin: '4px 0 0', fontSize: 13, color: T.muted, overflowWrap: 'anywhere' }}>{note}</dd>}
    </div>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "Tue, Mar 4: 6.2 mi at 9:41 per mile". A run of another year has its year: "Wed, Dec 3, 2025: ...". */
function runText(run: WaveRun, today: string): string {
  return `${longDayIn(run.date, today)}: ${one(run.mi)} mi${run.pace ? ` at ${run.pace} per mile` : ''}`;
}

const legendItem = { display: 'inline-flex', alignItems: 'center', gap: 6 } as const;

/**
 * The runs of the window (about 13 months) as a wave: one bar per run, up and down from a centre line, placed by date.
 * A gap with no bar is a time with no run. Bands under the wave mark the steady blocks and the drop-offs.
 */
export default function RunWave({ year, today }: { year: OsYear | undefined; today: string }) {
  const rhythm = useMemo(() => runRhythm(year, today), [year, today]);
  const { runs, windowDays } = rhythm;
  const [picked, setPicked] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pin = useRef(newEndPin());
  const hasChart = runs.length > 0 && windowDays > 0;

  // The newest runs are at the right end. A hidden tab has no width, so this waits for the first width,
  // and it holds the end at each new width (a wide screen has no scroll yet) until the athlete scrolls away.
  useEffect(() => {
    const el = scroller.current;
    if (!hasChart || !el || typeof ResizeObserver === 'undefined') return;
    pin.current = newEndPin();
    const fit = () => {
      const left = pinOnResize(pin.current, el);
      if (left !== null) el.scrollLeft = left;
    };
    const onScroll = () => pinOnScroll(pin.current, el);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', onScroll);
    };
  }, [hasChart]);

  // "the last 13 months": the words follow the length of the window.
  const windowText = windowWords(windowDays > 0 ? windowDays : YEAR_DAYS);
  const when = (ymd: string) => shortDayIn(ymd, today);

  if (!hasChart) {
    return (
      <section className="os-span" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
        <h2 style={cardTitle}>RUN RHYTHM</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>
          {year ? `No runs in the log for ${windowText} yet. Sync Strava to fill this, and each run shows here as one bar.` : 'Your runs are still loading. If this stays empty, sync Strava to fill it.'}
        </p>
      </section>
    );
  }

  // The picked run is kept by its id: a refresh of the page can change the list.
  const pickedIndex = picked ? runs.findIndex((r) => r.id === picked) : -1;
  const selected = pickedIndex >= 0 ? pickedIndex : runs.length - 1;
  const run = runs[selected];
  const maxMi = Math.max(...runs.map((r) => r.mi));
  const first = dayNum(rhythm.from);
  /** The place of a day in the plot, in percent from the left. */
  const pct = (dayIndex: number) => (Math.min(windowDays, Math.max(0, dayIndex)) / windowDays) * 100;
  const mid = (r: WaveRun) => pct(r.dayIndex + 0.5);

  /** The run nearest to a pointer position. */
  const nearest = (clientX: number, box: DOMRect): number => {
    const day = ((clientX - box.left) / box.width) * windowDays;
    let best = 0;
    for (let i = 1; i < runs.length; i++) {
      if (Math.abs(runs[i].dayIndex + 0.5 - day) <= Math.abs(runs[best].dayIndex + 0.5 - day)) best = i;
    }
    return best;
  };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) setPicked(runs[nearest(e.clientX, box)].id);
  };
  // A mouse reads the wave on hover. A finger scrolls, and picks with a tap.
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) setPicked(runs[nearest(e.clientX, box)].id);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? runs.length - 1 : move ? selected + move : -1;
    if (next < 0 || next >= runs.length) return;
    e.preventDefault();
    if (next === selected) return;
    setPicked(runs[next].id);
    // The picked run stays in view.
    const el = scroller.current;
    if (!el) return;
    const x = (mid(runs[next]) / 100) * el.scrollWidth;
    if (x < el.scrollLeft + 24 || x > el.scrollLeft + el.clientWidth - 24) el.scrollLeft = x - el.clientWidth / 2;
  };

  const bands: { span: RunSpan; kind: 'steady' | 'drop' }[] = [
    ...rhythm.steady.map((span) => ({ span, kind: 'steady' as const })),
    ...rhythm.dropOffs.map((span) => ({ span, kind: 'drop' as const })),
  ];
  const bandBox = (span: RunSpan) => {
    const left = pct(dayNum(span.from) - first);
    return { left: `${left}%`, width: `${pct(dayNum(span.to) - first + 1) - left}%` };
  };
  const bandLabel = (span: RunSpan, kind: 'steady' | 'drop') => {
    const name = kind === 'steady' ? 'Steady' : 'Gap';
    // The weeks show when the band has room for them.
    return span.weeks * 7 * DAY_W >= (kind === 'steady' ? 96 : 72) ? `${name} · ${span.weeks} wk` : name;
  };

  // A tick and a label on the first day of each month. A month that is there for two years has its year on the old one.
  const months = monthTicks(rhythm.from, rhythm.to, today);

  const { best4, longestDropOff, steadiestMonth } = rhythm.insights;
  const short = rhythm.state === 'short';
  const longest = rhythm.longestRun;
  const summary = [
    `${plural(runs.length, 'run')} from ${when(rhythm.from)} to ${when(rhythm.to)}, ${one(rhythm.totalMi)} miles in total.`,
    longest ? `The longest run is ${one(longest.mi)} miles on ${when(longest.date)}.` : '',
    short ? '' : `${plural(rhythm.steady.length, 'steady block')} and ${plural(rhythm.dropOffs.length, 'drop-off')}.`,
    ...rhythm.steady.map((s) => `Steady from ${when(s.from)} to ${when(s.to)}, ${s.weeks} weeks${s.open ? ', and this week is not over' : ''}.`),
    ...rhythm.dropOffs.map((s) => `Drop-off from ${when(s.from)} to ${when(s.to)}, ${s.weeks} weeks.`),
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section className="os-span" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>RUN RHYTHM</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, overflowWrap: 'anywhere' }}>
          One bar for each run of {windowText}: a taller bar is a longer run, and an empty stretch is time with no run.
          {longest ? ` The tallest bar is ${one(longest.mi)} mi.` : ''}
        </p>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 14, margin: 0 }}>
        <Tile label="Runs" value={String(runs.length)} />
        <Tile label="Miles" value={String(Math.round(rhythm.totalMi))} unit="mi" />
        <Tile label="Typical week" value={one(rhythm.medianMi)} unit="mi" note="the middle one of your weeks with a run" />
        <Tile label="Longest run" value={longest ? one(longest.mi) : '—'} unit={longest ? 'mi' : undefined} note={longest ? when(longest.date) : undefined} />
      </dl>
      <div ref={scroller} style={{ minWidth: 0, overflowX: 'auto', overflowY: 'hidden', padding: 4 }}>
        <div style={{ minWidth: Math.round(windowDays * DAY_W) }}>
          <div
            className="os-runwave-plot"
            tabIndex={0}
            role="group"
            aria-label="Runs by date. Use the left and right arrow keys to read a run."
            onKeyDown={onKeyDown}
            onClick={onClick}
            onPointerMove={onPointerMove}
          >
            <div role="img" aria-label={summary}>
              <div aria-hidden="true" style={{ position: 'relative', height: PLOT_H, overflow: 'hidden' }}>
                {bands.map(({ span, kind }) => (
                  <span key={`${kind}-${span.from}`} style={{ position: 'absolute', top: 0, bottom: 0, ...bandBox(span), background: kind === 'steady' ? T.greenTint : T.orangeTint }} />
                ))}
                {months.map((m) => (
                  <span key={m.key} style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct(m.dayIndex)}%`, borderLeft: `1px solid ${T.line}` }} />
                ))}
                <span style={{ position: 'absolute', left: 0, right: 0, top: '50%', borderTop: `1px solid ${T.lineStrong}` }} />
                {/* The line of the picked run, so the color of its bar is not the only mark. */}
                <span style={{ position: 'absolute', top: 0, bottom: 0, left: `${mid(run)}%`, borderLeft: `1px solid ${T.text}`, opacity: 0.5 }} />
                {runs.map((r, i) => {
                  const h = Math.max(3, (r.mi / maxMi) * 100);
                  const on = i === selected;
                  // A second run of the same day sits next to the first.
                  const same = i > 0 && runs[i - 1].dayIndex === r.dayIndex ? BAR_W : 0;
                  return (
                    <span
                      key={`${r.id}-${i}`}
                      style={{
                        position: 'absolute',
                        left: `calc(${mid(r)}% + ${same}px)`,
                        top: `${50 - h / 2}%`,
                        height: `${h}%`,
                        minHeight: 3,
                        width: on ? BAR_W + 2 : BAR_W,
                        transform: 'translateX(-50%)',
                        borderRadius: 1,
                        background: on ? T.text : SERIES_COLOR.run,
                      }}
                    />
                  );
                })}
              </div>
              <div aria-hidden="true" style={{ position: 'relative', height: BAND_H, marginTop: 4 }}>
                {bands.map(({ span, kind }) => (
                  <span
                    key={`${kind}-${span.from}`}
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      ...bandBox(span),
                      boxSizing: 'border-box',
                      overflow: 'hidden',
                      padding: '0 3px',
                      borderTop: `3px solid ${kind === 'steady' ? T.green : T.orange}`,
                      background: kind === 'steady' ? T.greenTint : T.orangeTint,
                      color: kind === 'steady' ? T.greenText : T.orangeText,
                      fontSize: 12,
                      fontWeight: 700,
                      lineHeight: `${BAND_H - 3}px`,
                      whiteSpace: 'nowrap',
                      textAlign: 'center',
                    }}
                  >
                    {bandLabel(span, kind)}
                  </span>
                ))}
              </div>
              <div aria-hidden="true" style={{ position: 'relative', height: 16, marginTop: 4, fontSize: 12, lineHeight: '16px', color: T.muted }}>
                {months.map((m) =>
                  // A label too near the right end has no room.
                  m.dayIndex > windowDays - 10 ? null : (
                    <span key={m.key} style={{ position: 'absolute', left: `${pct(m.dayIndex)}%`, paddingLeft: 3, whiteSpace: 'nowrap' }}>
                      {m.label}
                    </span>
                  ),
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      <p aria-live="polite" style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.subtle, fontSize: 14, color: T.text, fontVariantNumeric: T.nums, overflowWrap: 'anywhere' }}>
        <span style={{ fontWeight: 700 }}>{runText(run, today)}</span>
        {run.title ? <span style={{ color: T.muted }}> · {run.title}</span> : null}
      </p>
      {short ? (
        <p style={{ margin: 0, fontSize: 14, color: T.muted }}>
          Your rhythm needs {RHYTHM_MIN_WEEKS} weeks of runs before it can find steady blocks and drop-offs. You have {plural(rhythm.weeksOfData, 'week')} so far. Keep
          going, and this fills in.
        </p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, lineHeight: 1.45, color: T.text, fontVariantNumeric: T.nums }}>
          <li>
            {best4 ? (
              <>
                <b>Best 4 weeks:</b> {one(best4.mi)} mi, from {when(best4.from)} to {when(best4.to)}.
              </>
            ) : (
              <>
                <b>Best 4 weeks:</b> not enough weeks yet.
              </>
            )}
          </li>
          <li>
            {longestDropOff ? (
              <>
                <b>Longest drop-off:</b> {longestDropOff.weeks} weeks with few or no miles, from {when(longestDropOff.from)} to {when(longestDropOff.to)}.
              </>
            ) : (
              <>
                <b>Longest drop-off:</b> none. You had no {DROP_MIN_WEEKS} weeks in a row with few or no miles.
              </>
            )}
          </li>
          <li>
            {steadiestMonth ? (
              <>
                <b>Most consistent month:</b> {monthLongIn(steadiestMonth.month, today)}, with {steadiestMonth.weeks} of {plural(steadiestMonth.of, 'week')} near your typical week or above.
              </>
            ) : (
              <>
                <b>Most consistent month:</b> no month stands out yet.
              </>
            )}
          </li>
        </ul>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>
        <span style={legendItem}>
          <span aria-hidden="true" style={{ width: 3, height: 14, borderRadius: 1, background: SERIES_COLOR.run, flex: 'none' }} />
          One run
        </span>
        {!short && (
          <>
            <span style={legendItem}>
              <span aria-hidden="true" style={{ width: 14, height: 10, boxSizing: 'border-box', background: T.greenTint, borderTop: `3px solid ${T.green}`, flex: 'none' }} />
              Steady: {STEADY_MIN_WEEKS} or more weeks in a row at 80% of your typical week or more
            </span>
            <span style={legendItem}>
              <span aria-hidden="true" style={{ width: 14, height: 10, boxSizing: 'border-box', background: T.orangeTint, borderTop: `3px solid ${T.orange}`, flex: 'none' }} />
              Gap: a drop-off, {DROP_MIN_WEEKS} or more weeks in a row under 40% of it
            </span>
          </>
        )}
      </div>
    </section>
  );
}
