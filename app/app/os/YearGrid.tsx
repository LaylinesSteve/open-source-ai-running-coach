'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { OsYear } from '@/lib/os-trends-types';
import { addDays, dayNum, dayText, dayTotals, newEndPin, one, pinOnResize, pinOnScroll, shortDayIn, yearGrid, type GridDay } from '@/lib/os-rhythm';
import { T, card, cardTitle } from './theme';

/** The side of one day square, and the space between two squares. */
const CELL = 15;
const GAP = 3;
const STEP = CELL + GAP;
/** The side of the "previous day" and "next day" buttons: a full touch target. */
const STEP_BTN = 44;
/** How strong the green of each level is. Level 0 has no green. */
const LEVEL_OPACITY = [0, 0.3, 0.5, 0.75, 1];

/** CSS of the grid. The page adds it to its own rules. */
export const CSS = `
  .os-yeargrid-day { position: relative; width: ${CELL}px; height: ${CELL}px; padding: 0; border: 0; border-radius: 3px; background: ${T.subtle}; cursor: pointer; }
  /* The green is a layer of its own, so the frame of the picked day keeps its full color. */
  .os-yeargrid-day::before { content: ""; position: absolute; inset: 0; border-radius: 3px; background: ${T.greenStrong}; opacity: 0; }
  .os-yeargrid-day[data-level="1"]::before { opacity: ${LEVEL_OPACITY[1]}; }
  .os-yeargrid-day[data-level="2"]::before { opacity: ${LEVEL_OPACITY[2]}; }
  .os-yeargrid-day[data-level="3"]::before { opacity: ${LEVEL_OPACITY[3]}; }
  .os-yeargrid-day[data-level="4"]::before { opacity: ${LEVEL_OPACITY[4]}; }
  .os-yeargrid-day:hover { box-shadow: 0 0 0 1.5px ${T.lineField}; }
  .os-yeargrid-day[aria-pressed="true"] { box-shadow: 0 0 0 1px ${T.bg}, 0 0 0 2.5px ${T.text}; z-index: 1; }
  .os-yeargrid-day:focus-visible { outline: 2px solid ${T.text}; outline-offset: 2px; z-index: 2; }
  /* A square is too small for a finger: these two move the picked day by one. */
  .os-yeargrid-step { flex: none; width: ${STEP_BTN}px; height: ${STEP_BTN}px; padding: 0; border: 1px solid ${T.lineField}; border-radius: ${T.radiusSm}px; background: ${T.bg}; color: ${T.text}; font: inherit; font-size: 20px; line-height: 1; cursor: pointer; }
  .os-yeargrid-step:disabled { color: ${T.faint}; cursor: default; }
  .os-yeargrid-step:focus-visible { outline: 2px solid ${T.text}; outline-offset: 2px; }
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

/** "3.7 h" from 60 minutes up, "45 min" below. */
function duration(min: number): { value: string; unit: string } {
  return min >= 60 ? { value: one(min / 60), unit: 'h' } : { value: String(Math.round(min)), unit: 'min' };
}

/**
 * Every day of the last 53 weeks as one square: the more minutes, the darker the green.
 * A day is a button: it shows its numbers under the grid.
 */
export default function YearGrid({ year, today }: { year: OsYear | undefined; today: string }) {
  const weeks = useMemo(() => yearGrid(year, today), [year, today]);
  const totals = useMemo(() => dayTotals(year, today), [year, today]);
  const [picked, setPicked] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pin = useRef(newEndPin());
  /** The day the two step buttons moved to, for a screen reader: the focus stays on the button. */
  const [said, setSaid] = useState('');

  const days = useMemo(() => {
    const map = new Map<string, GridDay>();
    for (const w of weeks) for (const d of w.days) if (d.inWindow) map.set(d.date, d);
    return map;
  }, [weeks]);
  const hasGrid = totals.activeDays > 0 && days.size > 0;
  // The grid opens on today. A picked day that left the window falls back to today.
  const selected = picked && days.has(picked) ? picked : days.has(today) ? today : [...days.keys()].pop() ?? '';

  // The newest weeks are at the right end. A hidden tab has no width, so this waits for the first width,
  // and it holds the end at each new width (a wide screen has no scroll yet) until the athlete scrolls away.
  useEffect(() => {
    const el = scroller.current;
    if (!hasGrid || !el || typeof ResizeObserver === 'undefined') return;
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
  }, [hasGrid]);

  if (!hasGrid) {
    return (
      <section className="os-span" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
        <h2 style={cardTitle}>EVERY DAY</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>
          {year ? 'No training in the log for the last year yet. Sync Strava to fill this, and each day you train gets a green square.' : 'Your year of training is still loading. If it stays empty, sync Strava to fill this.'}
        </p>
      </section>
    );
  }

  const all = [...days.keys()];
  const firstDay = all[0];
  const lastDay = all[all.length - 1];
  /** A step past the end of the grid stops on the first or the last day. */
  const clamp = (date: string) => (days.has(date) ? date : dayNum(date) < dayNum(firstDay) ? firstDay : lastDay);

  // Only one day is a tab stop. Up and down move by a day, left and right move by a week.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' ? -7 : e.key === 'ArrowRight' ? 7 : 0;
    const to = e.key === 'Home' ? firstDay : e.key === 'End' ? lastDay : move ? addDays(selected, move) : '';
    if (!to) return;
    const next = clamp(to);
    e.preventDefault();
    if (next === selected) return;
    setPicked(next);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)?.focus());
  };

  /** The two buttons next to the readout: one day back or on, with the clamp of the arrow keys. The square comes into view. */
  const step = (move: number) => {
    const next = clamp(addDays(selected, move));
    if (next === selected) return;
    setPicked(next);
    const to = days.get(next);
    if (to) setSaid(dayText(to, today));
    const el = scroller.current;
    const cell = el?.querySelector<HTMLElement>(`[data-date="${next}"]`);
    if (!el || !cell) return;
    const box = el.getBoundingClientRect();
    const at = cell.getBoundingClientRect();
    if (at.left < box.left + 4 || at.right > box.right - 4) el.scrollLeft += at.left - box.left - (el.clientWidth - at.width) / 2;
  };

  const total = duration(totals.totalMin);
  const biggest = totals.biggest ? duration(totals.biggest.min) : null;
  const longest = totals.longest;
  const pick = days.get(selected);
  const gridWidth = weeks.length * STEP - GAP;

  return (
    <section className="os-span" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>EVERY DAY</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, overflowWrap: 'anywhere' }}>
          One square for each day of the last year. A darker green means more minutes of training, measured against your own days.
        </p>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 14, margin: 0 }}>
        <Tile label="Active days" value={String(totals.activeDays)} note={totals.windowDays ? `of the ${totals.windowDays} days in the grid` : undefined} />
        <Tile
          label="Longest streak"
          value={longest ? String(longest.days) : '0'}
          unit={longest?.days === 1 ? 'day' : 'days'}
          note={longest ? (longest.days > 1 ? `${shortDayIn(longest.from, today)} to ${shortDayIn(longest.to, today)}, with no day off` : shortDayIn(longest.from, today)) : undefined}
        />
        <Tile label="Total time" value={total.value} unit={total.unit} note="all training" />
        <Tile label="Biggest day" value={biggest ? biggest.value : '—'} unit={biggest?.unit} note={totals.biggest ? shortDayIn(totals.biggest.date, today) : undefined} />
      </dl>
      <div style={{ display: 'flex', gap: 6 }}>
        <div aria-hidden="true" style={{ flex: 'none', width: 12, paddingTop: 20, display: 'grid', gridTemplateRows: `repeat(7, ${CELL}px)`, rowGap: GAP, fontSize: 12, lineHeight: `${CELL}px`, color: T.muted }}>
          {['M', '', 'W', '', 'F', '', ''].map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
        <div ref={scroller} style={{ flex: '1 1 0', minWidth: 0, overflowX: 'auto', overflowY: 'hidden', padding: '0 3px 6px' }}>
          <div style={{ width: gridWidth }}>
            <div aria-hidden="true" style={{ position: 'relative', height: 20, fontSize: 12, lineHeight: '16px', color: T.muted }}>
              {weeks.map((w, i) => {
                if (!w.monthLabel) return null;
                // A month that has one or two columns before the next label gets no label: the two would overlap.
                // A label with a year ("Dec 2025") is wider and needs one column more.
                const nextLabel = weeks.findIndex((later, j) => j > i && later.monthLabel);
                if (nextLabel > 0 && nextLabel - i < (w.monthLabel.length > 3 ? 4 : 3)) return null;
                // The label of the last columns stays inside the grid.
                const atEnd = i > weeks.length - 2;
                return (
                  <span key={w.weekStart} style={{ position: 'absolute', top: 0, whiteSpace: 'nowrap', ...(atEnd ? { right: 0 } : { left: i * STEP }) }}>
                    {w.monthLabel}
                  </span>
                );
              })}
            </div>
            <div
              role="group"
              aria-label="Days of the last year, by minutes of training. The arrow keys move by a day (up, down) or by a week (left, right)."
              onKeyDown={onKeyDown}
              style={{ display: 'grid', gridTemplateRows: `repeat(7, ${CELL}px)`, gridAutoFlow: 'column', gridAutoColumns: `${CELL}px`, gap: GAP, padding: '3px 0' }}
            >
              {weeks.map((w) =>
                w.days.map((d) =>
                  d.inWindow ? (
                    <button
                      key={d.date}
                      type="button"
                      className="os-yeargrid-day"
                      data-date={d.date}
                      data-level={d.level}
                      aria-label={dayText(d, today)}
                      aria-pressed={d.date === selected}
                      tabIndex={d.date === selected ? 0 : -1}
                      onClick={() => setPicked(d.date)}
                    />
                  ) : (
                    // A day after today, or before the year starts: an empty place, so the rows stay in line.
                    <span key={d.date} aria-hidden="true" />
                  ),
                ),
              )}
            </div>
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button type="button" className="os-yeargrid-step" aria-label="Previous day" disabled={!selected || selected === firstDay} onClick={() => step(-1)}>
          <span aria-hidden="true">‹</span>
        </button>
        {/* No live region on this line: the button of a day has the same text as its label. */}
        <p style={{ flex: '1 1 0', minWidth: 0, minHeight: STEP_BTN, boxSizing: 'border-box', display: 'flex', alignItems: 'center', margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.subtle, fontSize: 14, color: T.text, fontVariantNumeric: T.nums, overflowWrap: 'anywhere' }}>
          {pick ? dayText(pick, today) : 'Pick a day to see its numbers.'}
        </p>
        <button type="button" className="os-yeargrid-step" aria-label="Next day" disabled={!selected || selected === lastDay} onClick={() => step(1)}>
          <span aria-hidden="true">›</span>
        </button>
        {/* The two buttons keep the focus, so this says the day they moved to. */}
        <span className="os-sr" aria-live="polite">
          {said}
        </span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 16px', fontSize: 13, color: T.muted }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span style={{ marginRight: 2 }}>Less</span>
          {LEVEL_OPACITY.map((opacity, level) => (
            <span key={level} aria-hidden="true" style={{ position: 'relative', width: 12, height: 12, borderRadius: 3, background: T.subtle, overflow: 'hidden', flex: 'none' }}>
              <span style={{ position: 'absolute', inset: 0, background: T.greenStrong, opacity }} />
            </span>
          ))}
          <span style={{ marginLeft: 2 }}>More</span>
        </span>
        <span>Grey is a day with no training. The four greens are the quarters of your own training days, from short to long.</span>
      </div>
    </section>
  );
}
