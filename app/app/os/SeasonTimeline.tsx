'use client';

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { OsPlanInfo, OsPlanWeek, OsWeekDay } from '@/lib/os-types';
import { bandText, buildTimeline, fmtDay, spanText, timelineSummary, type SeasonTimeline as Timeline, type TimelineBand } from '@/lib/os-timeline';
import { T, card, cardTitle } from './theme';

/** CSS of the card. The page adds it to its own rules. */
export const CSS = `
  .os-season-band { cursor: pointer; }
  .os-season-band:hover { box-shadow: inset 0 0 0 1.5px ${T.lineStrong}; }
  /* The picked phase: a grey frame that has 4.7:1 on white, so the fill is not the only mark. */
  .os-season-band[aria-pressed="true"] { box-shadow: inset 0 0 0 2px ${T.lineField}; }
  .os-season-band:focus-visible, .os-season-race:focus-visible { outline: 2px solid ${T.text}; outline-offset: 1px; }
  .os-season-race:hover { text-decoration-thickness: 2px; }
`;

/** The smallest width of a phase: room for "Race week" and "wk 10 of 12". */
const BAND_MIN = 88;
const BAND_H = 56;
const GAP = 2;
/** The row of the "Today" label. */
const TODAY_H = 18;
/** The row of the race label. A label that is a link is a tap target. */
const RACE_H = 22;
const RACE_LINK_H = 44;

export interface SeasonTimelineProps {
  plan: OsPlanInfo | null | undefined;
  week: OsWeekDay[] | undefined;
  pastWeeks: OsPlanWeek[] | undefined;
  planWeeks: OsPlanWeek[] | undefined;
  /** The local date of today, YYYY-MM-DD. */
  today: string;
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums, overflowWrap: 'anywhere' }}>{value}</dd>
      {note && <dd style={{ margin: '4px 0 0', fontSize: 13, color: T.muted, overflowWrap: 'anywhere' }}>{note}</dd>}
    </div>
  );
}

/** Where a label sits against its line, so it stays inside the strip: to the right of the line, on it, or to the left. */
function labelSide(pos: number, inBand: number): CSSProperties {
  if (pos < 0.34) return { left: `${inBand * 100}%` };
  if (pos > 0.66) return { right: `${(1 - inBand) * 100}%` };
  return { left: `${inBand * 100}%`, transform: 'translateX(-50%)' };
}

/** A line of 2px at a share of the width, kept inside the band. */
function lineLeft(inBand: number): string {
  return `clamp(0px, calc(${inBand * 100}% - 1px), calc(100% - 2px))`;
}

function bandLook(b: TimelineBand): { background: string; border: string; name: string; sub: string } {
  if (b.when === 'past') return { background: T.bg, border: `1px solid ${T.line}`, name: T.muted, sub: T.muted };
  const now = b.when === 'now';
  if (b.kind === 'race') return { background: T.greenTint, border: now ? `2px solid ${T.greenStrong}` : `1px solid ${T.greenLine}`, name: T.greenText, sub: T.muted };
  if (b.kind === 'taper') return { background: T.subtle, border: now ? `2px solid ${T.lineField}` : `1px solid ${T.lineStrong}`, name: T.text, sub: T.muted };
  return { background: T.orangeTint, border: now ? `2px solid ${T.orangeStrong}` : `1px solid ${T.lineStrong}`, name: T.text, sub: T.muted };
}

const swatch = { width: 12, height: 10, boxSizing: 'border-box', flex: 'none', borderRadius: 2 } as const;
const legendItem = { display: 'inline-flex', alignItems: 'center', gap: 6 } as const;

function Empty({ text }: { text: string }) {
  return (
    <section className="os-span" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <h2 style={cardTitle}>SEASON</h2>
      <p style={{ margin: 0, color: T.muted, fontSize: 14, overflowWrap: 'anywhere' }}>{text}</p>
    </section>
  );
}

function raceTile(t: Timeline): { label: string; value: string; note?: string } {
  const d = t.daysToGo;
  if (d === null) return { label: 'Weeks to go', value: '—', note: 'The plan has no race date' };
  const date = fmtDay(t.raceDate, true);
  if (d < 0) return { label: 'Race', value: 'Done', note: date };
  if (d === 0) return { label: 'Race day', value: 'Today', note: date };
  if (d < 14) return { label: 'Days to go', value: String(d), note: date };
  return { label: 'Weeks to go', value: String(t.weeksToGo ?? 0), note: `${date} · ${d} days` };
}

/**
 * The season: the phases of the plan as one strip, from the first week to race day.
 * A phase is a button: it shows its weeks, its dates and its focus under the strip.
 */
export default function SeasonTimeline({ plan, week, pastWeeks, planWeeks, today }: SeasonTimelineProps) {
  const t = buildTimeline(plan, week, pastWeeks, planWeeks, today);
  const bands = t.bands;
  const hasStrip = t.state === 'ok' && bands.length > 0;
  const startIndex = t.current >= 0 ? t.current : t.todayPos === 'before' ? 0 : Math.max(0, t.next >= 0 ? t.next : bands.length - 1);
  // The picked phase is kept by its first week: a refresh of the page can change the list of phases.
  const [picked, setPicked] = useState<number | null>(null);
  const pickedIndex = picked === null ? -1 : bands.findIndex((b) => b.firstWeek === picked);
  const selected = pickedIndex >= 0 ? pickedIndex : startIndex;
  const scroller = useRef<HTMLDivElement>(null);
  const lastWidth = useRef(0);
  const startRef = useRef(startIndex);
  startRef.current = startIndex;

  // On a phone the strip scrolls sideways. It opens with the current phase in view.
  // A hidden tab has no width, so this waits for the first width.
  useEffect(() => {
    const el = scroller.current;
    if (!hasStrip || !el || typeof ResizeObserver === 'undefined') return;
    lastWidth.current = 0;
    const ro = new ResizeObserver(() => {
      const was = lastWidth.current;
      lastWidth.current = el.clientWidth;
      if (was > 0 || el.clientWidth === 0) return;
      const col = el.querySelector<HTMLElement>(`[data-band="${startRef.current}"]`);
      if (col) el.scrollLeft = col.offsetLeft - (el.clientWidth - col.offsetWidth) / 2;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasStrip]);

  if (plan === undefined) return <Empty text="Your plan is loading." />;
  if (!plan) {
    return <Empty text="No training plan yet. Build one on the Plan tab, and your season shows here: each phase from base to taper, and the weeks left to race day." />;
  }
  const raceName = plan.raceName?.trim() || 'your race';
  if (t.state === 'finished') {
    return <Empty text={`${t.raceDate ? `${raceName.charAt(0).toUpperCase()}${raceName.slice(1)} was on ${fmtDay(t.raceDate, true)}. ` : ''}This plan is finished. Build a new plan on the Plan tab, and your next season shows here.`} />;
  }
  if (!hasStrip) return <Empty text="Your plan has no weeks to show yet. Open the Plan tab to check it." />;

  // Only one phase is a tab stop. The arrow keys move between the phases.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!(e.target instanceof HTMLButtonElement)) return;
    const move = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? bands.length - 1 : move ? selected + move : -1;
    if (next < 0 || next >= bands.length || next === selected) return;
    e.preventDefault();
    setPicked(bands[next].firstWeek);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`button[data-band="${next}"]`)?.focus());
  };

  const cur = t.current >= 0 ? bands[t.current] : null;
  const nxt = t.next >= 0 ? bands[t.next] : null;
  const raceH = t.raceSpot ? (plan.courseUrl ? RACE_LINK_H : RACE_H) : 0;
  const todayH = t.todaySpot ? TODAY_H : 0;
  const markH = raceH + todayH;
  const race = raceTile(t);
  const raceLabel = `${raceName.charAt(0).toUpperCase()}${raceName.slice(1)} · ${fmtDay(t.raceDate)}`;
  const anyPast = bands.some((b) => b.when === 'past');
  const anyLater = bands.some((b) => b.when === 'later' && b.kind === 'training');
  const anyTaper = bands.some((b) => b.kind === 'taper' && b.when !== 'past');
  const anyRace = bands.some((b) => b.kind === 'race' && b.when !== 'past');
  const picks = bands[selected];

  return (
    <section className="os-span" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>SEASON</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, overflowWrap: 'anywhere' }}>{timelineSummary(t, plan.raceName)}</p>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 14, margin: 0 }}>
        <Tile label={race.label} value={race.value} note={race.note} />
        <Tile
          label="Phase now"
          value={cur ? cur.name : t.todayPos === 'before' ? 'Not started' : '—'}
          note={cur ? `week ${t.weekInBand} of ${cur.weeks} in this phase` : t.todayPos === 'before' ? `The plan starts ${fmtDay(t.start)}` : 'No plan week covers today'}
        />
        <Tile
          label="Next phase"
          value={nxt ? nxt.name : '—'}
          note={nxt ? `starts ${fmtDay(nxt.start)}${t.nextInDays !== null && t.nextInDays > 0 ? `, in ${spanText(t.nextInDays)}` : ''}` : 'This is the last phase of the plan'}
        />
      </dl>
      <div ref={scroller} style={{ minWidth: 0, overflowX: 'auto', overflowY: 'hidden', padding: '3px 3px 4px' }}>
        <div role="group" aria-label="Phases of the plan, first to last" onKeyDown={onKeyDown} style={{ display: 'flex', gap: GAP, minWidth: bands.length * (BAND_MIN + GAP) - GAP, fontVariantNumeric: T.nums }}>
          {bands.map((b, i) => {
            const look = bandLook(b);
            const raceHere = t.raceSpot && t.raceSpot.band === i ? t.raceSpot : null;
            const todayHere = t.todaySpot && t.todaySpot.band === i ? t.todaySpot : null;
            const sub = b.when === 'now' && b.weeks > 1 ? `wk ${t.weekInBand} of ${b.weeks}` : `${b.weeks} wk`;
            const raceText = (
              <>
                <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: T.green, flex: 'none' }} />
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{raceLabel}</span>
              </>
            );
            const raceStyle: CSSProperties = {
              position: 'absolute',
              top: 0,
              height: raceH,
              maxWidth: 200,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              fontWeight: 700,
              lineHeight: 1,
              whiteSpace: 'nowrap',
              color: T.greenText,
              background: T.bg,
              ...(raceHere ? labelSide(t.racePos ?? 1, raceHere.inBand) : {}),
            };
            return (
              <div
                key={b.firstWeek}
                data-band={i}
                style={{ position: 'relative', zIndex: raceHere ? 2 : todayHere ? 1 : undefined, flex: `${b.weeks} 1 0`, minWidth: BAND_MIN, paddingTop: markH, display: 'flex', flexDirection: 'column', gap: 4 }}
              >
                <button
                  type="button"
                  className="os-season-band"
                  data-band={i}
                  aria-label={bandText(b, t)}
                  aria-pressed={i === selected}
                  tabIndex={i === selected ? 0 : -1}
                  onClick={() => setPicked(b.firstWeek)}
                  style={{
                    height: BAND_H,
                    minWidth: 0,
                    padding: '0 6px',
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 3,
                    borderRadius: 6,
                    background: look.background,
                    border: look.border,
                    fontFamily: T.body,
                    overflow: 'hidden',
                  }}
                >
                  <span style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13, fontWeight: 700, lineHeight: 1.1, color: look.name }}>{b.name}</span>
                  <span style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, lineHeight: 1.1, color: look.sub }}>{sub}</span>
                </button>
                {/* One small mark for each week: grey is done, dark is this week. */}
                <div aria-hidden="true" style={{ display: 'flex', gap: 2, height: 4 }}>
                  {t.weeks.slice(b.firstIndex, b.firstIndex + b.weeks).map((w) => (
                    <span key={w.num} style={{ flex: '1 1 0', minWidth: 0, borderRadius: 2, background: w.when === 'now' ? T.text : w.when === 'past' ? T.grey : T.line }} />
                  ))}
                </div>
                {raceHere && (
                  <>
                    <span aria-hidden="true" style={{ position: 'absolute', top: raceH - 2, height: todayH + BAND_H + 2, width: 2, left: lineLeft(raceHere.inBand), background: T.greenStrong, pointerEvents: 'none' }} />
                    {plan.courseUrl ? (
                      <a href={plan.courseUrl} className="os-season-race" aria-label={`${raceLabel.replace(' · ', ', race day ')}. Open the race course.`} style={{ ...raceStyle, textDecoration: 'underline' }}>
                        {raceText}
                      </a>
                    ) : (
                      <span style={raceStyle}>
                        <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>Race day: </span>
                        {raceText}
                      </span>
                    )}
                  </>
                )}
                {todayHere && (
                  <>
                    <span aria-hidden="true" style={{ position: 'absolute', top: raceH + TODAY_H - 3, height: BAND_H + 3, width: 2, left: lineLeft(todayHere.inBand), background: T.text, pointerEvents: 'none' }} />
                    <span
                      aria-hidden="true"
                      style={{ position: 'absolute', top: raceH, height: TODAY_H - 4, padding: '0 3px', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, lineHeight: 1, whiteSpace: 'nowrap', color: T.text, background: T.bg, pointerEvents: 'none', ...labelSide(typeof t.todayPos === 'number' ? t.todayPos : 0, todayHere.inBand) }}
                    >
                      Today
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {/* No live region: the button of the phase has the same text as its label. */}
      <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.subtle, fontSize: 14, color: T.text, overflowWrap: 'anywhere' }}>{picks ? bandText(picks, t) : ''}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>
        {anyPast && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ ...swatch, background: T.bg, border: `1px solid ${T.lineStrong}` }} />
            Done
          </span>
        )}
        {cur && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ ...swatch, background: T.orangeTint, border: `2px solid ${T.orangeStrong}` }} />
            The phase you are in
          </span>
        )}
        {anyLater && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ ...swatch, background: T.orangeTint, border: `1px solid ${T.lineStrong}` }} />
            To come
          </span>
        )}
        {anyTaper && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ ...swatch, background: T.subtle, border: `1px solid ${T.lineStrong}` }} />
            Taper (less running, to be fresh for the race)
          </span>
        )}
        {anyRace && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ ...swatch, background: T.greenTint, border: `1px solid ${T.greenLine}` }} />
            Race week
          </span>
        )}
        <span style={legendItem}>
          <span aria-hidden="true" style={{ width: 12, height: 4, borderRadius: 2, background: T.grey }} />
          One mark for each week
        </span>
      </div>
    </section>
  );
}
