'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { OsLadder, OsLadderWeek } from '@/lib/os-types';
import { T, card, cardTitle } from './theme';

/** CSS of the chart. The page adds it to its own rules. */
export const LADDER_CSS = `
  .os-ladder-col { background: transparent; }
  .os-ladder-col:hover { background: ${T.subtle}; }
  /* The selected week: a grey frame that has 4.7:1 on white, so the fill is not the only mark. */
  .os-ladder-col[aria-pressed="true"] { background: ${T.subtle}; box-shadow: inset 0 0 0 1.5px ${T.lineField}; }
  @media (min-width: 1024px) {
    .os-ladder { grid-column: 1 / -1; }
  }
`;

const PLOT_H = 170;
const AXIS_W = 34;
/** Room above the plot for the number of the tallest bar. */
const LABEL_H = 16;
/** The smallest width of a week. A chart with more weeks than the card has room for scrolls sideways. */
const COL_MIN = 38;
/** The share of the planned long run that counts as done. The same share as a run day of the plan. */
const DONE_SHARE = 0.9;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type When = 'past' | 'now' | 'later';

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

function mondayOf(ymd: string): string {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(ms)) return ymd;
  const dow = new Date(ms).getUTCDay();
  return new Date(ms - ((dow + 6) % 7) * 86400000).toISOString().slice(0, 10);
}

function whenOf(week: OsLadderWeek, thisMonday: string): When {
  return week.weekStart === thisMonday ? 'now' : week.weekStart < thisMonday ? 'past' : 'later';
}

/** "44% of the race" when the race length is known. */
function share(miles: number, raceMiles: number | undefined): string {
  return raceMiles ? `${Math.round((miles / raceMiles) * 100)}%` : '';
}

/** A two-day mark shows only when a second day adds miles to the long run. */
function hasPair(long: number, pair: number | undefined): pair is number {
  return typeof pair === 'number' && pair > long + 0.05;
}

/** What the page knows about the weeks, for the text of one week. */
interface Frame {
  raceMiles: number | undefined;
  hasPlan: boolean;
  /** The Monday of the first week of the plan. '' with no plan. */
  planFirst: string;
}

function weekName(w: OsLadderWeek, when: When, frame: Frame): string {
  const start = `${when === 'later' ? 'starts' : 'started'} ${longDate(w.weekStart)}`;
  if (w.num) return `Week ${w.num}, ${start}`;
  return `Week ${w.weekStart < frame.planFirst ? 'before' : 'after'} the plan, ${start}`;
}

/** The full sentence of a week, for the screen reader and for the line under the chart. */
function weekText(w: OsLadderWeek, when: When, frame: Frame): string {
  const { raceMiles, hasPlan } = frame;
  const pct = (mi: number) => (raceMiles ? ` (${share(mi, raceMiles)} of ${hasPlan ? 'the race' : 'your goal distance'})` : '');
  const parts = [hasPlan ? weekName(w, when, frame) : `Week of ${longDate(w.weekStart)}`];
  if (when === 'now') parts.push('this week, not complete');
  if (w.race) parts.push('race week');
  else if (w.taper) parts.push('taper');
  if (when !== 'later') {
    if (w.longMi > 0) {
      parts.push(`longest run ${one(w.longMi)} miles${pct(w.longMi)}`);
      if (hasPair(w.longMi, w.pairMi)) parts.push(`best two days in a row ${one(w.pairMi)} miles${pct(w.pairMi)}`);
      // The green fill is not the only mark of a long run that met the plan.
      if (!w.race && typeof w.planLongMi === 'number' && w.longMi >= DONE_SHARE * w.planLongMi) parts.push('plan met');
    } else {
      parts.push(when === 'now' ? 'no run yet' : 'no run');
    }
  }
  if (w.race && when !== 'past') parts.push(raceMiles ? `the race is ${one(raceMiles)} miles` : 'the race');
  else if (typeof w.planLongMi === 'number' && !w.race) {
    parts.push(`plan: long run ${one(w.planLongMi)} miles${pct(w.planLongMi)}`);
    if (hasPair(w.planLongMi, w.planPairMi)) parts.push(`two days in a row ${one(w.planPairMi)} miles${pct(w.planPairMi)}`);
  }
  return `${parts.join(', ')}.`;
}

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

const swatch = { width: 10, height: 10, boxSizing: 'border-box', flex: 'none' } as const;
const legendItem = { display: 'inline-flex', alignItems: 'center', gap: 6 } as const;

/**
 * The long-run ladder. For each week: the longest run and the best two days in a row, against the length of the race.
 * An outline is the plan of a week and a filled bar is the run in the log. A week is a button: it shows its numbers under the chart.
 */
export default function LadderChart({ ladder, today, raceName }: { ladder: OsLadder | undefined; today: string; raceName?: string }) {
  const weeks = ladder?.weeks ?? [];
  const raceMiles = ladder?.raceMiles;
  const thisMonday = mondayOf(today);
  const nowIndex = weeks.findIndex((w) => w.weekStart === thisMonday);
  const startIndex = nowIndex >= 0 ? nowIndex : weeks.length && weeks[0].weekStart > thisMonday ? 0 : weeks.length - 1;
  // The picked week is kept by its Monday: a refresh of the page can change the list of weeks.
  const [picked, setPicked] = useState<string | null>(null);
  const pickedIndex = picked ? weeks.findIndex((w) => w.weekStart === picked) : -1;
  const selected = pickedIndex >= 0 ? pickedIndex : startIndex;
  const scroller = useRef<HTMLDivElement>(null);
  const lastWidth = useRef(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const hasPlan = weeks.some((w) => typeof w.num === 'number');
  const anyRun = weeks.some((w) => w.longMi > 0);
  const anyRung = weeks.some((w) => typeof w.planLongMi === 'number');
  const hasChart = weeks.length >= 2 && (anyRun || anyRung);

  // The chart opens with the selected week in the middle. A hidden tab has no width, so this waits for the first width.
  // The empty card has no chart: the effect runs again when the chart comes.
  useEffect(() => {
    const el = scroller.current;
    if (!hasChart || !el || typeof ResizeObserver === 'undefined') return;
    lastWidth.current = 0;
    const ro = new ResizeObserver(() => {
      const was = lastWidth.current;
      lastWidth.current = el.clientWidth;
      if (was > 0 || el.clientWidth === 0) return;
      const col = el.querySelector<HTMLElement>(`[data-col="${selectedRef.current}"]`);
      if (col) el.scrollLeft = col.offsetLeft - (el.clientWidth - col.offsetWidth) / 2;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasChart]);

  if (!hasChart) {
    return (
      <section className="os-ladder" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
        <h2 style={cardTitle}>LONG-RUN LADDER</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>No runs in the log yet. Sync Strava, and your longest run of each week shows here.</p>
      </section>
    );
  }

  const when = weeks.map((w) => whenOf(w, thisMonday));
  const done = weeks.filter((_, i) => when[i] !== 'later');
  const bestLong = done.reduce<OsLadderWeek | null>((best, w) => (w.longMi > (best?.longMi ?? 0) ? w : best), null);
  const bestPair = done.reduce<OsLadderWeek | null>((best, w) => (hasPair(w.longMi, w.pairMi) && w.pairMi > (best?.pairMi ?? 0) ? w : best), null);
  // The long runs of the plan that are still to do, in order.
  const toDo = weeks.filter((w, i) => when[i] !== 'past' && !w.race && typeof w.planLongMi === 'number' && !(when[i] === 'now' && w.longMi >= DONE_SHARE * w.planLongMi));
  // The next rung: the first of them that is longer than the longest run so far. With no such run, the next long run.
  const higher = toDo.find((w) => (w.planLongMi ?? 0) > (bestLong?.longMi ?? 0));
  const nextRung = higher ?? toDo[0];

  // The top of the axis. With a race length, the race is the 100% line and the axis is in percent of it.
  const tallest = Math.max(0, ...weeks.map((w, i) => Math.max(when[i] === 'later' ? 0 : w.pairMi, w.race ? 0 : w.planPairMi ?? w.planLongMi ?? 0)));
  const topPct = raceMiles ? Math.max(100, Math.ceil(((tallest / raceMiles) * 100) / 25) * 25) : 0;
  const topMiles = raceMiles ? (raceMiles * topPct) / 100 : Math.max(10, Math.ceil(tallest / 5) * 5);
  const h = (miles: number) => Math.min(100, (miles / topMiles) * 100);
  const ticks = raceMiles ? [...new Set([topPct, 100, 50, 0])] : [topMiles, topMiles / 2, 0];
  const tickPos = (t: number) => (raceMiles ? (t / topPct) * 100 : (t / topMiles) * 100);
  const num = (miles: number) => (raceMiles ? String(Math.round((miles / raceMiles) * 100)) : String(Math.round(miles)));

  const anyTaper = weeks.some((w) => w.taper);
  const anyPairRan = weeks.some((w, i) => when[i] !== 'later' && hasPair(w.longMi, w.pairMi));
  const anyPairPlan = weeks.some((w, i) => when[i] !== 'past' && !(when[i] === 'now' && hasPair(w.longMi, w.pairMi)) && hasPair(w.planLongMi ?? 0, w.planPairMi));
  const frame: Frame = { raceMiles, hasPlan, planFirst: weeks.find((w) => typeof w.num === 'number')?.weekStart ?? '' };

  // Only one bar is a tab stop. The arrow keys move between the weeks.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? weeks.length - 1 : move ? selected + move : -1;
    if (next < 0 || next >= weeks.length || next === selected) return;
    e.preventDefault();
    setPicked(weeks[next].weekStart);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-col="${next}"]`)?.focus());
  };

  const goal = raceMiles ? `${one(raceMiles)} mi` : '';
  const intro = raceMiles
    ? hasPlan
      ? `Your longest run of each week${raceName ? ` on the way to ${raceName}` : ''}, as a share of the ${goal} race. Outlines are the plan, filled bars are what you ran.`
      : `Your longest run of each week, as a share of your ${goal} goal distance.`
    : `Your longest run of each week, in miles. ${hasPlan ? 'Outlines are the plan, filled bars are what you ran.' : ''}`;
  const picks = weeks[selected];

  return (
    <section className="os-ladder" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>LONG-RUN LADDER</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, overflowWrap: 'anywhere' }}>{intro.trim()}</p>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 14, margin: 0 }}>
        <Tile
          label="Longest run"
          value={bestLong ? one(bestLong.longMi) : '0'}
          unit="mi"
          note={bestLong ? [raceMiles ? `${share(bestLong.longMi, raceMiles)} of ${goal}` : '', bestLong.longDate ? longDate(bestLong.longDate) : ''].filter(Boolean).join(' · ') : undefined}
        />
        <Tile
          label="Best two days in a row"
          value={bestPair ? one(bestPair.pairMi) : '—'}
          unit={bestPair ? 'mi' : undefined}
          note={bestPair ? [raceMiles ? `${share(bestPair.pairMi, raceMiles)} of ${goal}` : '', `week of ${longDate(bestPair.weekStart)}`].filter(Boolean).join(' · ') : 'No two run days in a row yet'}
        />
        {hasPlan && (
          <Tile
            label={higher || !nextRung ? 'Next rung' : 'Next long run'}
            value={nextRung?.planLongMi ? one(nextRung.planLongMi) : '—'}
            unit={nextRung ? 'mi' : undefined}
            note={nextRung ? (nextRung.weekStart === thisMonday ? 'this week' : `week of ${longDate(nextRung.weekStart)}`) : anyRung ? 'The long runs of the plan are done' : 'The plan gives no long run in miles'}
          />
        )}
      </dl>
      <div style={{ display: 'flex', gap: 6, fontVariantNumeric: T.nums }}>
        <div aria-hidden="true" style={{ position: 'relative', flex: 'none', width: AXIS_W, height: PLOT_H, marginTop: LABEL_H, fontSize: 12, color: T.muted }}>
          {ticks.map((t) => (
            <span key={t} style={{ position: 'absolute', right: 0, bottom: `${tickPos(t)}%`, transform: 'translateY(50%)', lineHeight: 1, whiteSpace: 'nowrap' }}>
              {raceMiles ? `${t}%` : t}
            </span>
          ))}
        </div>
        <div ref={scroller} style={{ flex: '1 1 0', minWidth: 0, overflowX: 'auto', overflowY: 'hidden', paddingTop: LABEL_H, paddingBottom: 4 }}>
          <div style={{ minWidth: weeks.length * COL_MIN }}>
            <div
              role="group"
              aria-label={raceMiles ? `Weeks, by longest run as a share of ${hasPlan ? 'the race' : 'your goal distance'}` : 'Weeks, by longest run in miles'}
              onKeyDown={onKeyDown}
              style={{ position: 'relative', display: 'flex', height: PLOT_H }}
            >
              {ticks.map((t) => {
                const raceLine = !!raceMiles && t === 100;
                return (
                  <span
                    key={t}
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: `${tickPos(t)}%`,
                      borderTop: raceLine ? `2px dashed ${T.green}` : `1px solid ${t === 0 ? T.lineStrong : T.line}`,
                    }}
                  />
                );
              })}
              {weeks.map((w, i) => {
                const at = when[i];
                const plan = w.race ? raceMiles ?? w.planLongMi ?? 0 : w.planLongMi ?? 0;
                const ran = at === 'later' ? 0 : w.longMi;
                const met = plan > 0 && ran >= DONE_SHARE * plan;
                const edge = w.race ? T.green : w.taper ? T.grey : T.orange;
                const tint = w.race ? T.greenTint : w.taper ? T.subtle : T.orangeTint;
                const planH = plan > 0 ? h(plan) : 0;
                const ranH = ran > 0 ? h(ran) : 0;
                // A past week shows its two days in the log; a later week shows the two days of the plan.
                const pairRan = at !== 'later' && hasPair(w.longMi, w.pairMi) ? h(w.pairMi) : 0;
                const pairPlan = at !== 'past' && !pairRan && hasPair(w.planLongMi ?? 0, w.planPairMi) ? h(w.planPairMi) : 0;
                // The number is for the run of a past week, so it sits on the filled bar. An outline or a two-day mark
                // that is too near moves it above that mark.
                const near = (mark: number, base: number) => mark > base && ((mark - base) * PLOT_H) / 100 < 22;
                const ownTop = at !== 'later' && ranH > 0 ? ranH : planH;
                const barTop = near(planH, ownTop) ? planH : ownTop;
                const mark = Math.max(pairRan, pairPlan);
                const top = near(mark, barTop) ? mark : barTop;
                const value = at === 'later' ? (w.race ? 'Race' : plan > 0 ? num(plan) : '') : ran > 0 ? num(ran) : w.race ? 'Race' : '';
                const bar = { position: 'absolute', left: '50%', bottom: 0, width: '70%', maxWidth: 40, transform: 'translateX(-50%)', borderRadius: '3px 3px 0 0', boxSizing: 'border-box' } as const;
                const tick = { position: 'absolute', left: '8%', right: '8%', height: 0, boxSizing: 'border-box' } as const;
                return (
                  <button
                    key={w.weekStart}
                    type="button"
                    className="os-ladder-col"
                    data-col={i}
                    aria-label={weekText(w, at, frame)}
                    aria-pressed={i === selected}
                    tabIndex={i === selected ? 0 : -1}
                    onClick={() => setPicked(w.weekStart)}
                    style={{ position: 'relative', flex: '1 1 0', minWidth: 0, height: '100%', padding: 0, border: 0, borderRadius: 4, cursor: 'pointer' }}
                  >
                    {planH > 0 && <span style={{ ...bar, height: `${planH}%`, minHeight: 3, background: tint, border: `1.5px solid ${edge}`, borderBottom: 0 }} />}
                    {ranH > 0 && <span style={{ ...bar, width: '46%', maxWidth: 26, height: `${ranH}%`, minHeight: 3, background: met ? T.green : T.orange }} />}
                    {pairRan > 0 && <span style={{ ...tick, bottom: `calc(${pairRan}% - 1.5px)`, borderTop: `3px solid ${T.ink}` }} />}
                    {pairPlan > 0 && <span style={{ ...tick, bottom: `calc(${pairPlan}% - 1px)`, borderTop: `2px dashed ${T.ink}` }} />}
                    {value && (
                      <span style={{ position: 'absolute', left: '50%', bottom: `calc(${top}% + 4px)`, transform: 'translateX(-50%)', fontSize: 12, fontWeight: 600, lineHeight: 1, color: T.text, whiteSpace: 'nowrap' }}>
                        {value}
                      </span>
                    )}
                    {at === 'now' && <span style={{ position: 'absolute', left: '15%', right: '15%', bottom: -6, height: 3, borderRadius: 2, background: T.text }} />}
                  </button>
                );
              })}
            </div>
            <div aria-hidden="true" style={{ display: 'flex', marginTop: 10, height: 16 }}>
              {weeks.map((w, i) => (
                <span key={w.weekStart} style={{ position: 'relative', flex: '1 1 0', minWidth: 0 }}>
                  <span
                    style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', fontSize: 12, lineHeight: '16px', whiteSpace: 'nowrap', color: when[i] === 'now' ? T.text : T.muted, fontWeight: when[i] === 'now' ? 700 : 400 }}
                  >
                    {shortDate(w.weekStart)}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
      {/* No live region: the button of the week has the same text as its label. */}
      <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.subtle, fontSize: 14, color: T.text, overflowWrap: 'anywhere' }}>
        {picks ? weekText(picks, when[selected], frame) : ''}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>
        {anyRung && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ ...swatch, background: T.orangeTint, border: `1.5px solid ${T.orange}` }} />
            Planned long run
          </span>
        )}
        <span style={legendItem}>
          <span aria-hidden="true" style={{ ...swatch, background: T.orange }} />
          Longest run
        </span>
        {anyRung && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ ...swatch, background: T.green }} />
            Longest run, plan met
          </span>
        )}
        {anyPairRan && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ width: 14, height: 0, borderTop: `3px solid ${T.ink}` }} />
            Two days in a row
          </span>
        )}
        {anyPairPlan && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ width: 14, height: 0, borderTop: `2px dashed ${T.ink}` }} />
            Two days in a row, plan
          </span>
        )}
        {anyTaper && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ ...swatch, background: T.subtle, border: `1.5px solid ${T.grey}` }} />
            Taper
          </span>
        )}
        {raceMiles && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ width: 14, height: 0, borderTop: `2px dashed ${T.green}` }} />
            {hasPlan ? 'Race distance' : 'Goal distance'}
          </span>
        )}
        <span style={legendItem}>
          <span aria-hidden="true" style={{ width: 12, height: 3, borderRadius: 2, background: T.text }} />
          This week
        </span>
      </div>
    </section>
  );
}
