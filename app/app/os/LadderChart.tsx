'use client';

import { useState, type KeyboardEvent, type MouseEvent } from 'react';
import { labelledRungs, ladderView, type LadderMode, type LadderView, type Rung } from '@/lib/os-ladder-view';
import type { OsLadder } from '@/lib/os-types';
import { T, card, cardTitle } from './theme';

/** CSS of the card. The page adds it to its own rules. */
export const LADDER_CSS = `
  .os-ladder-plot { cursor: pointer; }
  .os-ladder-rung { background: transparent; }
  .os-ladder-mode { background: ${T.bg}; color: ${T.muted}; }
  .os-ladder-mode:hover { color: ${T.text}; }
  /* The picked measure: a dark frame and bold text, so the fill is not the only mark. */
  .os-ladder-mode[aria-pressed="true"] { background: ${T.subtle}; color: ${T.text}; font-weight: 700; box-shadow: inset 0 0 0 1.5px ${T.lineField}; }
  @media (min-width: 1024px) {
    .os-ladder { grid-column: 1 / -1; }
  }
`;

/** The height of the ladder, and the room above the top rung and under the ground. */
const LADDER_H = 420;
const PAD = 16;
/** The room for the miles at the left of the ladder and for the note at its right. */
const LEFT_W = 58;
const RIGHT_W = 132;
const RAIL_W = 4;
/** The room one label needs, so two labels do not touch. */
const LABEL_GAP = 14;
/** How many open rungs the list beside the ladder names. */
const LIST_MAX = 6;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function day(ymd: string, today: string): string {
  const month = MONTHS[Number(ymd.slice(5, 7)) - 1];
  if (!month) return ymd;
  // A date of another year says its year: the ladder can hold a year of weeks.
  const year = ymd.slice(0, 4) === today.slice(0, 4) ? '' : `, ${ymd.slice(0, 4)}`;
  return `${month} ${Number(ymd.slice(8, 10))}${year}`;
}

function one(n: number): string {
  return String(Math.round(n * 10) / 10);
}

function share(miles: number, view: LadderView): string {
  return view.raceMiles ? `${Math.round((miles / view.raceMiles) * 100)}% of the ${view.hasPlan ? 'race' : 'goal'} distance` : '';
}

/** The full sentence of a rung, for the screen reader and for the line beside the ladder. */
function rungText(rung: Rung, view: LadderView, today: string, raceName?: string): string {
  const pct = share(rung.mi, view);
  const two = view.mode === 'pair';
  if (rung.kind === 'race') {
    const what = view.hasPlan ? `the race${raceName ? `, ${raceName}` : ''}` : 'your goal distance';
    const when = view.raceWeek ? ` Race week starts ${day(view.raceWeek, today)}.` : '';
    if (rung.runs.length) return `${one(rung.mi)} mi: the top of the ladder, ${what}. You ran it: ${one(rung.runs[0].mi)} mi, ${rung.runs[0].week ? `the week of ${day(rung.runs[0].date, today)}` : day(rung.runs[0].date, today)}.`;
    const bestMi = view.best?.mi ?? 0;
    const soFar = two ? 'Your best two days in a row so far are' : 'Your longest run so far is';
    const gap = !view.best ? '' : bestMi >= rung.mi ? ` ${soFar} ${one(bestMi)} mi, longer than this.` : ` ${soFar} ${one(bestMi)} mi, ${Math.round((bestMi / rung.mi) * 100)}% of the way up.`;
    return `${one(rung.mi)} mi: the top of the ladder, ${what}.${when}${gap}`;
  }
  if (rung.kind === 'plan') {
    const weeks = rung.planned.map((w) => day(w.weekStart, today));
    const when = weeks.length > 1 ? `the weeks of ${weeks.slice(0, 3).join(', ')}${weeks.length > 3 ? ` and ${weeks.length - 3} more` : ''}` : `the week of ${weeks[0]}`;
    return `${one(rung.mi)} mi: ${rung.next ? 'your next rung, ' : 'an open rung, '}${two ? 'two days in a row ' : ''}in the plan for ${when}.${pct ? ` ${pct}.` : ''}`;
  }
  const [first, ...rest] = rung.runs;
  const over = view.raceMiles && rung.mi > view.raceMiles;
  const when = first.week ? `the week of ${day(first.date, today)}` : day(first.date, today);
  const parts = [`${one(rung.mi)} mi: ${rung.best ? (two ? 'your best two days in a row so far' : 'your longest run so far') : two ? 'two days in a row you did' : 'a long run you did'}, ${when}.`];
  const more = two ? 'week' : 'run';
  if (rest.length) parts.push(`${rest.length === 1 ? `One more ${more}` : `${rest.length} more ${more}s`} of about this length.`);
  if (over) parts.push(`Longer than the ${view.hasPlan ? 'race' : 'goal'} distance, so it sits at the top.`);
  else if (pct) parts.push(`${pct}.`);
  if (rung.planned.length) parts.push(`The plan asks for it again in the week of ${day(rung.planned[0].weekStart, today)}.`);
  return parts.join(' ');
}

/** The short note at the right of a rung. */
function rungNote(rung: Rung, today: string, raceName?: string, hasPlan = true): string {
  if (rung.kind === 'race') return raceName || (hasPlan ? 'Race' : 'Goal');
  if (rung.kind === 'plan') return `plan · ${day(rung.planned[0].weekStart, today).replace(/, \d{4}$/, '')}`;
  const first = rung.runs[0];
  const when = day(first.date, today).replace(/, \d{4}$/, '');
  // Two days have no day of their own: the note names the week.
  const label = first.week ? `wk of ${when}` : when;
  return rung.runs.length > 1 ? `${label} · ${rung.runs.length}×` : label;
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

const legendItem = { display: 'inline-flex', alignItems: 'center', gap: 6 } as const;

/**
 * The long-run ladder: a ladder from the ground to the race distance. Each long run in the log is a rung at the
 * height of its miles, each long run the plan still asks for is an open rung, and the race is the top rung.
 * A rung is a button: it shows its runs beside the ladder.
 */
export default function LadderChart({ ladder, today, raceName }: { ladder: OsLadder | undefined; today: string; raceName?: string }) {
  // What a rung measures: the longest run of a week, or the best two days in a row of a week.
  const [mode, setMode] = useState<LadderMode>('day');
  const view = ladderView(ladder, today, mode);
  const { rungs, best, next, pair, single, top } = view;
  const two = mode === 'pair';
  // The picked rung is kept by its id: a refresh of the page can change the list of rungs.
  const [picked, setPicked] = useState<string | null>(null);
  const start = best ?? next ?? rungs[rungs.length - 1];
  const selected = rungs.find((r) => r.id === picked) ?? start;

  if (!rungs.some((r) => r.kind !== 'race')) {
    return (
      <section className="os-ladder" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
        <h2 style={cardTitle}>LONG-RUN LADDER</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>
          No long run in the log yet. Sync Strava, and each long run becomes a rung on the way up to your race distance.
        </p>
      </section>
    );
  }

  const plotH = LADDER_H - 2 * PAD;
  const pxPerMile = plotH / top;
  const y = (mi: number) => PAD + Math.min(top, Math.max(0, mi)) * pxPerMile;
  // The other measure, as a mark on the right rail: the best two days beside the long runs, or the longest run beside the two days.
  const mark = pair ? { mi: pair.mi, label: `2 days · ${one(pair.mi)} mi` } : single ? { mi: single.mi, label: `1 day · ${one(single.mi)} mi` } : null;
  // The mark asks for a label as an open rung does.
  const pairRung: Rung | null = mark ? { id: 'pair', kind: 'plan', mi: mark.mi, runs: [], planned: [] } : null;
  const labels = labelledRungs(pairRung ? [...rungs, pairRung] : rungs, pxPerMile, LABEL_GAP, top);

  const index = rungs.indexOf(selected);
  // Only one rung is a tab stop. Up and Down move between the rungs.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? rungs.length - 1 : move ? index + move : -1;
    if (to < 0 || to >= rungs.length || to === index) return;
    e.preventDefault();
    setPicked(rungs[to].id);
    const group = e.currentTarget;
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-rung="${to}"]`)?.focus());
  };
  // Rungs can be a few pixels apart, so a tap picks the rung nearest to the finger.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = box.bottom - e.clientY;
    const near = rungs.reduce((a, b) => (Math.abs(y(b.mi) - at) < Math.abs(y(a.mi) - at) ? b : a));
    setPicked(near.id);
  };

  const goal = view.raceMiles ? `${one(view.raceMiles)} mi` : '';
  const rungIntro = two
    ? `Each week's best two days in a row are a rung at the height of their miles${view.hasPlan ? ', and the two-day blocks still in the plan are open rungs' : ''}.`
    : `Each long run you did is a rung at the height of its miles${view.hasPlan ? ', and each long run still in the plan is an open rung' : ''}.`;
  const intro = view.raceMiles
    ? `A ladder from the ground to ${view.hasPlan ? `the ${goal} of ${raceName || 'your race'}` : `your ${goal} goal`}. ${rungIntro}`
    : rungIntro;

  // The open rungs in the order of the plan, for the list beside the ladder.
  const toClimb = rungs
    .flatMap((r) => r.planned)
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const summary = `Ladder with ${rungs.length} rungs from 0 to ${one(top)} miles. ${best ? `${two ? 'Your best two days in a row are' : 'Your longest run is'} ${one(best.mi)} miles.` : 'No long run yet.'} ${next ? `The next rung is ${one(next.mi)} miles.` : ''}`;

  return (
    <section className="os-ladder" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>LONG-RUN LADDER</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, overflowWrap: 'anywhere' }}>{intro}</p>
        <div role="group" aria-label="What a rung measures" style={{ display: 'flex', gap: 6, marginTop: 6, maxWidth: 360 }}>
          {(
            [
              ['day', 'Longest run'],
              ['pair', 'Two days in a row'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="os-ladder-mode"
              aria-pressed={mode === key}
              onClick={() => {
                setMode(key);
                // The rungs of the two measures differ, so the pick starts again at the best rung.
                setPicked(null);
              }}
              style={{ flex: '1 1 0', minHeight: T.tap, padding: '0 10px', border: `1px solid ${T.line}`, borderRadius: T.radiusSm, fontFamily: T.body, fontSize: 14, cursor: 'pointer' }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px 32px', alignItems: 'flex-start' }}>
        <div
          role="group"
          aria-label={summary.trim()}
          className="os-ladder-plot"
          onKeyDown={onKeyDown}
          onClick={onClick}
          style={{ position: 'relative', flex: '1 1 280px', maxWidth: 440, minWidth: 0, height: LADDER_H, fontVariantNumeric: T.nums }}
        >
          {/* The two rails. */}
          <span aria-hidden="true" style={{ position: 'absolute', left: LEFT_W, top: PAD - 10, bottom: PAD - 2, width: RAIL_W, borderRadius: 2, background: T.lineStrong }} />
          <span aria-hidden="true" style={{ position: 'absolute', right: RIGHT_W, top: PAD - 10, bottom: PAD - 2, width: RAIL_W, borderRadius: 2, background: T.lineStrong }} />
          {/* The ground. */}
          <span aria-hidden="true" style={{ position: 'absolute', left: LEFT_W - 6, right: RIGHT_W - 14, bottom: PAD - 2, borderTop: `2px solid ${T.lineField}` }} />
          <span aria-hidden="true" style={{ position: 'absolute', left: 0, width: LEFT_W - 12, bottom: PAD - 8, textAlign: 'right', fontSize: 12, lineHeight: 1, color: T.muted }}>
            0
          </span>

          {rungs.map((rung, i) => {
            const on = rung === selected;
            const labelled = labels.has(rung.id);
            // A label that moved up to make room. A picked rung with no label of its own shows it on the rung.
            const lift = labels.get(rung.id) ?? 0;
            const labelTop = `calc(50% - ${lift}px)`;
            const line =
              rung.kind === 'race'
                ? { borderTop: `5px solid ${T.green}` }
                : rung.kind === 'plan'
                  ? { borderTop: `3px dashed ${T.orange}` }
                  : { borderTop: `${rung.best ? 6 : 4}px solid ${T.greenStrong}` };
            const strong = rung.kind === 'race' || rung.best || rung.next || on;
            return (
              <button
                key={rung.id}
                type="button"
                className="os-ladder-rung"
                data-rung={i}
                aria-label={rungText(rung, view, today, raceName)}
                aria-pressed={on}
                tabIndex={on ? 0 : -1}
                // The plot picks the nearest rung for a tap. The button is for the keyboard and the screen reader.
                onClick={(e) => {
                  e.stopPropagation();
                  setPicked(rung.id);
                }}
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: y(rung.mi) - 11,
                  height: 22,
                  padding: 0,
                  border: 0,
                  borderRadius: 4,
                  cursor: 'pointer',
                  pointerEvents: 'none',
                  zIndex: on ? 2 : 1,
                }}
              >
                {/* A frame only: a fill would hide the rungs a few pixels away. */}
                {on && <span style={{ position: 'absolute', inset: 0, borderRadius: 4, boxShadow: `inset 0 0 0 1.5px ${T.lineField}` }} />}
                <span style={{ position: 'absolute', left: LEFT_W + RAIL_W, right: RIGHT_W + RAIL_W, top: '50%', transform: 'translateY(-50%)', height: 0, ...line }} />
                {rung.best && (
                  <span
                    style={{
                      position: 'absolute',
                      left: `calc(${LEFT_W}px + (100% - ${LEFT_W + RIGHT_W}px) / 2)`,
                      top: '50%',
                      transform: 'translate(-50%, -50%)',
                      padding: '2px 7px',
                      borderRadius: 9,
                      background: T.greenStrong,
                      color: '#FFFFFF',
                      fontSize: 11,
                      fontWeight: 700,
                      lineHeight: 1.2,
                      letterSpacing: '0.04em',
                    }}
                  >
                    YOU
                  </span>
                )}
                {(labelled || on) && (
                  <>
                    <span style={{ position: 'absolute', left: 0, width: LEFT_W - 8, top: labelTop, transform: 'translateY(-50%)', textAlign: 'right', fontSize: 12, lineHeight: 1, whiteSpace: 'nowrap', color: strong ? T.text : T.muted, fontWeight: strong ? 700 : 400 }}>
                      {one(rung.mi)} mi
                    </span>
                    <span
                      style={{ position: 'absolute', right: 0, width: RIGHT_W - 10, top: labelTop, transform: 'translateY(-50%)', textAlign: 'left', fontSize: 12, lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: rung.kind === 'race' ? T.greenText : rung.kind === 'plan' ? T.orangeText : strong ? T.text : T.muted, fontWeight: strong ? 700 : 400 }}
                    >
                      {rungNote(rung, today, raceName, view.hasPlan)}
                    </span>
                  </>
                )}
              </button>
            );
          })}

          {/* The other measure: a mark on the right rail. */}
          {mark && (
            <span aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: y(mark.mi) - 8, height: 16, pointerEvents: 'none' }}>
              <span style={{ position: 'absolute', right: RIGHT_W - 4, top: '50%', width: 12, height: 12, transform: 'translateY(-50%) rotate(45deg)', background: T.ink }} />
              {labels.has('pair') && (
                <span style={{ position: 'absolute', right: 0, width: RIGHT_W - 16, top: '50%', transform: 'translateY(-50%)', fontSize: 12, lineHeight: 1, whiteSpace: 'nowrap', color: T.muted }}>
                  {mark.label}
                </span>
              )}
            </span>
          )}
        </div>

        <div style={{ flex: '1 1 260px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 14, margin: 0 }}>
            <Tile label={two ? 'Best two days in a row' : 'Longest run'} value={best?.runs.length ? one(best.runs[0].mi) : '0'} unit="mi" note={best?.runs.length ? [view.raceMiles ? `${Math.round((best.runs[0].mi / view.raceMiles) * 100)}% of ${goal}` : '', best.runs[0].week ? `week of ${day(best.runs[0].date, today)}` : day(best.runs[0].date, today)].filter(Boolean).join(' · ') : 'No long run yet'} />
            {two ? (
              <Tile
                label="Longest single run"
                value={single ? one(single.mi) : best?.runs.length ? one(best.runs[0].mi) : '—'}
                unit={single || best?.runs.length ? 'mi' : undefined}
                note={single ? (single.week ? `week of ${day(single.date, today)}` : day(single.date, today)) : best?.runs.length ? 'No second day added miles yet' : undefined}
              />
            ) : (
              <Tile
                label="Best two days in a row"
                value={pair ? one(pair.mi) : '—'}
                unit={pair ? 'mi' : undefined}
                note={pair ? [view.raceMiles ? `${Math.round((pair.mi / view.raceMiles) * 100)}% of ${goal}` : '', `week of ${day(pair.weekStart, today)}`].filter(Boolean).join(' · ') : 'No two run days that beat your longest run'}
              />
            )}
            {view.hasPlan && (
              <Tile
                label="Next rung"
                value={next ? one(next.mi) : '—'}
                unit={next ? 'mi' : undefined}
                note={next ? `week of ${day(next.planned[0].weekStart, today)}` : toClimb.length ? (two ? 'The plan has no bigger two days than your best' : 'The plan has no longer run than your longest') : 'The long runs of the plan are done'}
              />
            )}
          </dl>

          {/* No live region: the button of the rung has the same text as its label. */}
          <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.subtle, fontSize: 14, color: T.text, overflowWrap: 'anywhere' }}>
            {rungText(selected, view, today, raceName)}
          </p>

          {toClimb.length > 0 && (
            <div>
              <h3 style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.muted }}>{two ? 'Two-day blocks still in the plan' : 'Long runs still in the plan'}</h3>
              <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, color: T.text, fontVariantNumeric: T.nums }}>
                {toClimb.slice(0, LIST_MAX).map((item) => (
                  <li key={item.weekStart} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ color: T.muted }}>Week of {day(item.weekStart, today)}</span>
                    <span style={{ fontWeight: 600 }}>{one(item.mi)} mi</span>
                  </li>
                ))}
                {toClimb.length > LIST_MAX && (
                  <li style={{ color: T.muted }}>
                    and {toClimb.length - LIST_MAX} more
                  </li>
                )}
                {view.raceMiles && view.hasPlan && (
                  <li style={{ display: 'flex', justifyContent: 'space-between', gap: 12, paddingTop: 4, borderTop: `1px solid ${T.line}` }}>
                    <span style={{ color: T.greenText, fontWeight: 600 }}>{raceName || 'Race'}</span>
                    <span style={{ fontWeight: 600 }}>{goal}</span>
                  </li>
                )}
              </ol>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: T.muted }}>
            <span style={legendItem}>
              <span aria-hidden="true" style={{ width: 16, height: 0, borderTop: `4px solid ${T.greenStrong}` }} />
              {two ? 'Two days in a row you did' : 'A long run you did'}
            </span>
            {rungs.some((r) => r.kind === 'plan') && (
              <span style={legendItem}>
                <span aria-hidden="true" style={{ width: 16, height: 0, borderTop: `3px dashed ${T.orange}` }} />
                Open rung, in the plan
              </span>
            )}
            {view.raceMiles && (
              <span style={legendItem}>
                <span aria-hidden="true" style={{ width: 16, height: 0, borderTop: `5px solid ${T.green}` }} />
                {view.hasPlan ? 'Race distance' : 'Goal distance'}
              </span>
            )}
            {mark && (
              <span style={legendItem}>
                <span aria-hidden="true" style={{ width: 9, height: 9, transform: 'rotate(45deg)', background: T.ink }} />
                {two ? 'Longest single run' : 'Best two days in a row'}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
