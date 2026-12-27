'use client';

import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { OsPlanInfo, OsPlanWeek, OsWeekDay } from '@/lib/os-types';
import { T, card, cardTitle } from './theme';

/** One week of the plan as a bar. */
export interface BuildBar {
  num: number;
  /** The Monday of the week, YYYY-MM-DD. */
  start: string;
  /** The planned miles of the week: the middle of its goal. null when the goal has no miles. */
  goal: number | null;
  /** The lowest miles that meet the goal. 0 when the goal has no miles. */
  goalMin: number;
  /** The run miles in the log. */
  ran: number;
  when: 'past' | 'now' | 'later';
  taper: boolean;
  race: boolean;
  /** The page of the week list: 0 is the current week, a negative number is a past week. */
  offset: number;
}

function ranMiles(days: OsWeekDay[]): number {
  return days.reduce((sum, d) => sum + d.entries.reduce((s, e) => s + (e.kind === 'run' ? e.distanceMi ?? 0 : 0), 0), 0);
}

function isTaper(phase: string | undefined, race: boolean): boolean {
  return !race && !!phase && phase.includes('Taper');
}

/** All weeks of the plan in order, from the weeks of the snapshot. */
export function buildBars(week: OsWeekDay[], past: OsPlanWeek[], later: OsPlanWeek[], plan: OsPlanInfo | null): BuildBar[] {
  if (!plan) return [];
  const other = (w: OsPlanWeek, when: 'past' | 'later', offset: number): BuildBar => ({
    num: w.num,
    start: w.days[0]?.date ?? '',
    goal: typeof w.goalMid === 'number' ? w.goalMid : null,
    goalMin: w.goalMin ?? 0,
    ran: when === 'past' ? ranMiles(w.days) : 0,
    when,
    taper: isTaper(w.phase, !!w.raceWeek),
    race: !!w.raceWeek,
    offset,
  });
  const bars = past.map((w, i) => other(w, 'past', i - past.length));
  if (plan.weekNum >= 1 && plan.weekNum <= plan.totalWeeks) {
    bars.push({
      num: plan.weekNum,
      start: week[0]?.date ?? '',
      goal: typeof plan.weekGoalMid === 'number' ? plan.weekGoalMid : null,
      goalMin: plan.weekGoalMin ?? 0,
      ran: ranMiles(week),
      when: 'now',
      taper: isTaper(plan.weekPhase, !!plan.weekRace),
      race: !!plan.weekRace,
      offset: 0,
    });
  }
  later.forEach((w, i) => bars.push(other(w, 'later', i + 1)));
  return bars;
}

/** CSS of the chart. The page adds it to its own rules. */
export const BUILD_CSS = `
  .os-build-col { background: transparent; }
  .os-build-col:hover { background: ${T.subtle}; }
  /* The selected week: a grey frame that has 4.7:1 on white, so the fill is not the only mark. */
  .os-build-col[aria-pressed="true"] { background: ${T.subtle}; box-shadow: inset 0 0 0 1.5px ${T.lineField}; }
  @media (min-width: 1024px) {
    .os-span { grid-column: 1 / -1; }
  }
`;

const PLOT_H = 150;
const AXIS_W = 26;
/** Room above the plot for the number of the tallest bar. */
const LABEL_H = 16;
/** The smallest width of a week. A plan with more weeks than the card has room for scrolls sideways. */
const COL_MIN = 38;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return m && d ? `${Number(m)}/${Number(d)}` : '';
}

function longDate(ymd: string): string {
  const month = MONTHS[Number(ymd.slice(5, 7)) - 1];
  return month ? `${month} ${Number(ymd.slice(8, 10))}` : ymd;
}

function one(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** The top of the axis: a round number of miles at or above the tallest bar. */
function axisMax(miles: number): number {
  return Math.max(20, Math.ceil(miles / 10) * 10);
}

function barLabel(b: BuildBar): string {
  const parts = [`Week ${b.num}, ${b.when === 'later' ? 'starts' : 'started'} ${longDate(b.start)}`];
  if (b.when === 'now') parts.push('this week');
  if (b.race) parts.push('race week');
  else if (b.taper) parts.push('taper');
  if (b.when === 'later') {
    if (b.goal != null) parts.push(`plan ${one(b.goal)} miles`);
  } else {
    parts.push(b.goal != null ? `ran ${one(b.ran)} of ${one(b.goal)} miles` : `ran ${one(b.ran)} miles`);
    if (b.goalMin > 0 && b.ran >= b.goalMin) parts.push('goal met');
  }
  return `${parts.join(', ')}. Show this week.`;
}

const swatch = { width: 10, height: 10, boxSizing: 'border-box', flex: 'none' } as const;

/**
 * The miles of every week of the plan. An outline is the plan of a week and a filled bar is the miles in the log.
 * A bar is a button: it shows its week in the list below.
 */
export default function BuildChart({ bars, raceName, offset, onSelect }: { bars: BuildBar[]; raceName: string; offset: number; onSelect: (offset: number) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const selectedNum = bars.find((b) => b.offset === offset)?.num ?? bars.find((b) => b.when === 'now')?.num ?? 0;
  const lastWidth = useRef(0);

  // The chart opens with the week on the page in the middle. A hidden tab has no width, so this waits for the first width.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const was = lastWidth.current;
      lastWidth.current = el.clientWidth;
      if (was > 0 || el.clientWidth === 0) return;
      const col = el.querySelector<HTMLElement>(`[data-week="${selectedNum}"]`);
      if (col) el.scrollLeft = col.offsetLeft - (el.clientWidth - col.offsetWidth) / 2;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [selectedNum]);

  // A week change from the buttons of the list keeps its bar in view. Only the chart moves, not the page.
  useEffect(() => {
    const el = scroller.current;
    const col = el?.querySelector<HTMLElement>(`[data-week="${selectedNum}"]`);
    if (!el || !col || el.clientWidth === 0) return;
    if (col.offsetLeft < el.scrollLeft) el.scrollLeft = col.offsetLeft;
    else if (col.offsetLeft + col.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = col.offsetLeft + col.offsetWidth - el.clientWidth;
  }, [selectedNum]);

  if (bars.length < 2) return null;
  const max = axisMax(Math.max(0, ...bars.filter((b) => !b.race).map((b) => Math.max(b.goal ?? 0, b.ran))));
  const pct = (miles: number) => Math.min(100, (miles / max) * 100);
  const selected = bars.findIndex((b) => b.offset === offset);
  // No week of the plan is on the page (the plan has not started, or it is finished): the tab stop is the bar nearest to today.
  const focusable = selected >= 0 ? selected : bars[0].when === 'later' ? 0 : bars.length - 1;
  const anyTaper = bars.some((b) => b.taper);
  const anyRace = bars.some((b) => b.race);

  // Only one bar is a tab stop. The arrow keys move between the weeks.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    // With no selected bar, the first arrow key selects the bar that has the focus.
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? bars.length - 1 : move ? (selected >= 0 ? selected + move : focusable) : -1;
    if (next < 0 || next >= bars.length || next === selected) return;
    e.preventDefault();
    onSelect(bars[next].offset);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-week="${bars[next].num}"]`)?.focus());
  };

  return (
    <section className="os-span" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>BUILD TO RACE DAY</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, overflowWrap: 'anywhere' }}>
          Weekly miles to {raceName}. Outlines are the plan, filled bars are what you ran. Pick a week to see its days below.
        </p>
      </div>
      <div style={{ display: 'flex', gap: 6, fontVariantNumeric: T.nums }}>
        <div aria-hidden="true" style={{ position: 'relative', flex: 'none', width: AXIS_W, height: PLOT_H, marginTop: LABEL_H, fontSize: 12, color: T.muted }}>
          {[max, max / 2, 0].map((v) => (
            <span key={v} style={{ position: 'absolute', right: 0, bottom: `${(v / max) * 100}%`, transform: 'translateY(50%)', lineHeight: 1 }}>
              {v}
            </span>
          ))}
        </div>
        <div ref={scroller} style={{ flex: '1 1 0', minWidth: 0, overflowX: 'auto', overflowY: 'hidden', paddingTop: LABEL_H, paddingBottom: 4 }}>
          <div style={{ minWidth: bars.length * COL_MIN }}>
          <div role="group" aria-label="Weeks of the plan, by miles" onKeyDown={onKeyDown} style={{ position: 'relative', display: 'flex', height: PLOT_H }}>
            {[max, max / 2, 0].map((v) => (
              <span key={v} aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: `${(v / max) * 100}%`, borderTop: `1px solid ${v === 0 ? T.lineStrong : T.line}` }} />
            ))}
            {bars.map((b, i) => {
              const met = b.goalMin > 0 && b.ran >= b.goalMin;
              const edge = b.race ? T.green : b.taper ? T.grey : T.orange;
              const tint = b.race ? T.greenTint : b.taper ? T.subtle : T.orangeTint;
              const planH = b.race ? 100 : b.goal != null ? pct(b.goal) : 0;
              const ranH = b.when === 'later' ? 0 : pct(b.ran);
              // A later week shows its plan, a past week its run miles, and the current week both.
              const planText = b.race ? 'Race' : b.goal != null ? String(Math.round(b.goal)) : '';
              const ranText = b.ran > 0 ? String(Math.round(b.ran)) : '';
              const value = b.when === 'later' ? planText : b.when === 'now' && planText && !b.race ? `${ranText || 0}/${planText}` : ranText;
              const bar = { position: 'absolute', left: '50%', bottom: 0, width: '78%', maxWidth: 44, transform: 'translateX(-50%)', borderRadius: '3px 3px 0 0', boxSizing: 'border-box' } as const;
              return (
                <button
                  key={b.num}
                  type="button"
                  className="os-build-col"
                  data-week={b.num}
                  aria-label={barLabel(b)}
                  aria-pressed={i === selected}
                  tabIndex={i === focusable ? 0 : -1}
                  onClick={() => onSelect(b.offset)}
                  style={{ position: 'relative', flex: '1 1 0', minWidth: 0, height: '100%', padding: 0, border: 0, borderRadius: 4, cursor: 'pointer' }}
                >
                  {planH > 0 && <span style={{ ...bar, height: `${planH}%`, minHeight: 3, background: tint, border: `1.5px solid ${edge}`, borderBottom: 0 }} />}
                  {ranH > 0 && <span style={{ ...bar, height: `${ranH}%`, minHeight: 3, background: met ? T.green : T.orange }} />}
                  {value && (
                    <span className="os-build-val" style={{ position: 'absolute', left: '50%', bottom: `calc(${Math.max(planH, ranH)}% + 3px)`, transform: 'translateX(-50%)', fontSize: 12, fontWeight: 600, lineHeight: 1, color: T.text, whiteSpace: 'nowrap' }}>
                      {value}
                    </span>
                  )}
                  {b.when === 'now' && <span style={{ position: 'absolute', left: '15%', right: '15%', bottom: -6, height: 3, borderRadius: 2, background: T.text }} />}
                </button>
              );
            })}
          </div>
          <div aria-hidden="true" style={{ display: 'flex', marginTop: 10, height: 16 }}>
            {bars.map((b) => (
              <span key={b.num} style={{ position: 'relative', flex: '1 1 0', minWidth: 0 }}>
                <span
                  style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', fontSize: 12, lineHeight: '16px', whiteSpace: 'nowrap', color: b.when === 'now' ? T.text : T.muted, fontWeight: b.when === 'now' ? 700 : 400 }}
                >
                  {shortDate(b.start)}
                </span>
              </span>
            ))}
          </div>
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ ...swatch, background: T.orangeTint, border: `1.5px solid ${T.orange}` }} />
          Plan
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ ...swatch, background: T.orange }} />
          Ran
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ ...swatch, background: T.green }} />
          Ran, goal met
        </span>
        {anyTaper && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span aria-hidden="true" style={{ ...swatch, background: T.subtle, border: `1.5px solid ${T.grey}` }} />
            Taper
          </span>
        )}
        {anyRace && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span aria-hidden="true" style={{ ...swatch, background: T.greenTint, border: `1.5px solid ${T.green}` }} />
            Race week
          </span>
        )}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span aria-hidden="true" style={{ width: 12, height: 3, borderRadius: 2, background: T.text }} />
          This week
        </span>
      </div>
    </section>
  );
}
