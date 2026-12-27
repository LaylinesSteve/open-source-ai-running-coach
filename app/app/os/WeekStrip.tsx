'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { classPlan } from '@/lib/gym';
import type { GymIntents, GymPlan, OsPlanInfo, OsPlanWeek, OsWeekDay, WeekLoad } from '@/lib/os-types';
import { clock, pill } from './GymWorkout';
import { SERIES_COLOR, T, buttonSecondary, card, cardTitle, eyebrow } from './theme';

const nums = { fontVariantNumeric: T.nums } as const;

function hoursMinutes(sec: number): string {
  const min = Math.round(sec / 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}

/** The plan state of the class on the schedule of a day. null: no class to come on that day. */
function gymPlanOf(day: OsWeekDay, intents?: GymIntents): GymPlan | null {
  if (!day.gym) return null;
  return intents ? classPlan(day.gym, intents[day.date]) : (day.gymPlan ?? 'available');
}

/**
 * A mark for a session that is not a run. Gym is a circle (a ring when it is only planned), strength is a square
 * and "other" is an open diamond: each kind has its own shape, so the color is not the only sign.
 * Without a label the mark is decoration (the legend text names it).
 */
function Dot({ color, filled, square, diamond, label }: { color: string; filled: boolean; square?: boolean; diamond?: boolean; label?: string }) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
      style={{
        display: 'inline-block',
        flex: 'none',
        // The diamond is a 7 px square on its corner: about 10 px wide, so it has a 1 px margin on each side.
        width: diamond ? 7 : 8,
        height: diamond ? 7 : 8,
        margin: diamond ? '0 1px' : undefined,
        transform: diamond ? 'rotate(45deg)' : undefined,
        borderRadius: diamond ? 0 : square ? 2 : 4,
        boxSizing: 'border-box',
        border: `2px solid ${color}`,
        background: filled ? color : T.bg,
      }}
    />
  );
}

function DayCell({ day, isToday, isPast, intents }: { day: OsWeekDay; isToday: boolean; isPast: boolean; intents?: GymIntents }) {
  const runs = day.entries.filter((e) => e.kind === 'run');
  const ran = runs.length > 0;
  const loggedMi = runs.reduce((sum, e) => sum + (e.distanceMi ?? 0), 0);
  const plannedMi = day.planned ? parseFloat(day.planned.dist) : NaN;
  const hasPlannedRun = Number.isFinite(plannedMi) && plannedMi > 0;

  // A "0 mi" row has no distance to show, so it shows "Rest" only when the plan says so.
  let runText = '';
  // A day with a run shows the miles that were run, not the miles of the plan: the week total counts the same miles.
  if (ran) runText = loggedMi > 0 ? loggedMi.toFixed(1) : 'Run';
  else if (hasPlannedRun && day.planned) runText = day.planned.dist.replace(/\s*(mi|miles?)\s*$/i, '');
  else if (day.planned && /rest/i.test(`${day.planned.dist} ${day.planned.notes}`)) runText = 'Rest';
  const isMiles = runText !== '' && runText !== 'Rest' && runText !== 'Run';
  // A day that is over with a planned run and no run: the miles do not count toward the week.
  const missed = isPast && hasPlannedRun && !ran;

  const gymDone = day.entries.some((e) => e.kind === 'gym');
  // A class on the schedule gets a ring only when it is planned: the owner said yes.
  const gymPlanned = gymPlanOf(day, intents) === 'planned';
  const strengthDone = day.entries.some((e) => e.kind === 'strength');
  const otherDone = day.entries.some((e) => e.kind === 'ride' || e.kind === 'walk' || e.kind === 'other');

  // Done is green, today is orange, a day to come is white. The word under the number says the same.
  const tone = ran
    ? { bg: T.greenTint, line: T.greenLine, fg: T.greenText }
    : isToday
      ? { bg: T.orangeTint, line: T.orange, fg: T.text }
      : { bg: T.bg, line: T.line, fg: T.faint };

  return (
    <div
      aria-current={isToday ? 'date' : undefined}
      style={{
        minWidth: 0,
        padding: '8px 0 10px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
        background: tone.bg,
        border: `1px solid ${tone.line}`,
        borderRadius: T.radiusSm,
      }}
    >
      <span style={{ fontSize: 12, fontWeight: isToday ? 700 : 600, color: isToday ? T.text : T.muted }}>{day.day}</span>
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          minHeight: 22,
          fontFamily: isMiles ? T.display : undefined,
          fontSize: isMiles ? 22 : 12,
          fontWeight: isMiles ? 400 : 600,
          lineHeight: 1,
          // The small words ("Rest", "Run") are text, so they take a text color.
          color: isMiles ? tone.fg : ran ? T.greenText : T.muted,
          textDecoration: missed ? 'line-through' : undefined,
          whiteSpace: 'nowrap',
          ...nums,
        }}
      >
        {runText}
      </span>
      <span style={{ minHeight: 14, fontSize: 12, lineHeight: 1.15, fontWeight: ran ? 700 : 400, color: ran ? T.greenText : T.muted }}>
        {ran ? (
          <>
            {isMiles && <span className="os-sr">mi, run </span>}
            done
          </>
        ) : missed ? (
          <>
            <span className="os-sr">mi planned, </span>
            missed
          </>
        ) : (
          isMiles && 'mi'
        )}
      </span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 3, minHeight: 10 }}>
        {gymDone ? (
          <Dot color={SERIES_COLOR.gym} filled label="Gym class done" />
        ) : (
          gymPlanned && <Dot color={SERIES_COLOR.gym} filled={false} label="Gym class planned" />
        )}
        {strengthDone && <Dot color={SERIES_COLOR.strength} filled square label="Strength session done" />}
        {otherDone && <Dot color={SERIES_COLOR.other} filled={false} diamond label="Other activity" />}
      </span>
    </div>
  );
}

function Total({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 26, lineHeight: 1.1, ...nums }}>
        {value}
        {unit && <span style={{ fontFamily: T.body, fontSize: 12, color: T.muted }}> {unit}</span>}
      </dd>
    </div>
  );
}

const legendItem = { display: 'inline-flex', alignItems: 'center', gap: 6 } as const;

export default function WeekStrip({
  week,
  load,
  today,
  plan,
  intents,
}: {
  week: OsWeekDay[];
  load: WeekLoad | undefined;
  today: string;
  plan: OsPlanInfo | null;
  /** The owner's choices by date, with a click that is not saved yet. Absent: the plan state of the snapshot is used. */
  intents?: GymIntents;
}) {
  const runMi = load?.runMi ?? 0;
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 style={cardTitle}>THIS WEEK</h2>
      {week.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
          {week.map((day) => (
            <DayCell key={day.date} day={day} isToday={day.date === today} isPast={day.date < today} intents={intents} />
          ))}
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 12, color: T.muted }}>
        <span style={legendItem}>
          <Dot color={SERIES_COLOR.gym} filled /> Gym done
        </span>
        <span style={legendItem}>
          <Dot color={SERIES_COLOR.gym} filled={false} /> Class planned
        </span>
        <span style={legendItem}>
          <Dot color={SERIES_COLOR.strength} filled square /> Strength
        </span>
        <span style={legendItem}>
          <Dot color={SERIES_COLOR.other} filled={false} diamond /> Other
        </span>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, margin: 0, paddingTop: 12, borderTop: `1px solid ${T.line}` }}>
        <Total label="Run" value={runMi.toFixed(1)} unit={plan?.weekMiles ? `of ${plan.weekMiles}` : 'mi'} />
        <Total label="Gym" value={String(load?.gymSessions ?? 0)} />
        <Total label="Strength" value={String(load?.strengthSessions ?? 0)} />
        <Total label="Time" value={hoursMinutes(load?.totalSec ?? 0)} />
      </dl>
    </section>
  );
}

const GYM_STATE_WORD: Record<GymPlan, string> = {
  done: 'done',
  planned: 'planned',
  declined: 'not going',
  available: 'on the schedule, optional',
};

/** One line of a day in the plan list: a small label, then the text. */
function PlanLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '52px minmax(0, 1fr)', gap: 8, alignItems: 'baseline' }}>
      <span style={{ ...eyebrow, letterSpacing: '0.06em' }}>{label}</span>
      <span style={{ minWidth: 0, fontSize: 14, overflowWrap: 'anywhere', ...nums }}>{children}</span>
    </div>
  );
}

function PlanDay({ day, isToday, hasPlan, intents }: { day: OsWeekDay; isToday: boolean; hasPlan: boolean; intents?: GymIntents }) {
  const gymPlan = gymPlanOf(day, intents);
  const dayOfMonth = Number(day.date.slice(8)) || '';
  return (
    <li
      aria-current={isToday ? 'date' : undefined}
      style={{
        display: 'grid',
        gridTemplateColumns: '44px minmax(0, 1fr)',
        gap: 12,
        padding: 12,
        borderRadius: T.radiusSm,
        border: `1px solid ${isToday ? T.orange : T.line}`,
        background: isToday ? T.orangeTint : T.bg,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: isToday ? T.text : T.muted }}>{day.day}</span>
        <span style={{ fontFamily: T.display, fontSize: 26, lineHeight: 1, color: isToday ? T.text : T.faint, ...nums }}>{dayOfMonth}</span>
        {isToday && <span style={{ fontSize: 12, fontWeight: 700, color: T.orangeText }}>today</span>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        {hasPlan && (
          <PlanLine label="Run">
            {day.planned ? (
              <>
                <strong>{day.planned.dist}</strong>
                {day.planned.long && <span style={{ ...pill, marginLeft: 8, background: T.orangeTint, color: T.orangeText, border: isToday ? `1px solid ${T.orange}` : undefined }}>LONG RUN</span>}
                {day.planned.notes && <span style={{ display: 'block', color: T.muted, whiteSpace: 'pre-wrap' }}>{day.planned.notes}</span>}
              </>
            ) : (
              <span style={{ color: T.muted }}>No run planned</span>
            )}
          </PlanLine>
        )}
        {day.gym && gymPlan && (
          <PlanLine label="Gym">
            {clock(day.gym.startLocal)} {day.gym.name}
            <span style={{ color: T.muted }}>
              {' · '}
              {GYM_STATE_WORD[gymPlan]}
              {gymPlan === 'planned' && day.gym.registered ? ', registered' : ''}
            </span>
          </PlanLine>
        )}
        {day.entries.map((entry) => (
          <PlanLine key={entry.id} label="Done">
            <span style={{ color: T.greenText, fontWeight: 600 }}>
              <span aria-hidden="true">✓&nbsp;</span>
              {entry.title}
            </span>
            <span style={{ color: T.muted }}>
              {typeof entry.distanceMi === 'number' && entry.distanceMi > 0 ? ` · ${entry.distanceMi.toFixed(1)} mi` : ''}
              {typeof entry.durationSec === 'number' && entry.durationSec > 0 ? ` · ${hoursMinutes(entry.durationSec)}` : ''}
            </span>
          </PlanLine>
        ))}
        {!hasPlan && !(day.gym && gymPlan) && day.entries.length === 0 && <span style={{ color: T.muted, fontSize: 14 }}>Nothing logged</span>}
      </div>
    </li>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 28" from "2026-12-28". The text of the date is read, so the time zone of the browser does not move it. */
function monthDay(ymd: string): string {
  const month = MONTHS[Number(ymd.slice(5, 7)) - 1];
  return month ? `${month} ${Number(ymd.slice(8, 10))}` : ymd;
}

const pagerButton = { ...buttonSecondary, padding: '0 14px', fontSize: 14 } as const;

/** Previous and next week. The text between the buttons names the week on the page. */
function WeekPager({ label, page, pages, onPage, live }: { label: string; page: number; pages: number; onPage: (next: number) => void; live?: boolean }) {
  const first = page <= 0;
  const last = page >= pages - 1;
  return (
    <nav aria-label="Plan weeks" style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', alignItems: 'center', gap: 8 }}>
      <button type="button" className="os-btn" disabled={first} onClick={() => onPage(page - 1)} style={{ ...pagerButton, opacity: first ? 0.45 : 1, cursor: first ? 'default' : 'pointer' }}>
        <span aria-hidden="true">←&nbsp;</span>Prev<span className="os-sr">ious week</span>
      </button>
      <span aria-live={live ? 'polite' : undefined} style={{ minWidth: 0, textAlign: 'center', fontSize: 14, fontWeight: 600, color: T.text, overflowWrap: 'anywhere', ...nums }}>
        {label}
      </span>
      <button type="button" className="os-btn" disabled={last} onClick={() => onPage(page + 1)} style={{ ...pagerButton, opacity: last ? 0.45 : 1, cursor: last ? 'default' : 'pointer' }}>
        Next<span className="os-sr"> week</span>
        <span aria-hidden="true">&nbsp;→</span>
      </button>
    </nav>
  );
}

/**
 * The Plan tab: one week as a list. Each day has the planned run, the state of the gym class and the logged sessions.
 * The first page is the current week. The pages after it are the later weeks of the plan.
 */
export function WeekPlan({
  week,
  later,
  today,
  plan,
  intents,
}: {
  week: OsWeekDay[];
  /** The plan weeks after the current week. */
  later?: OsPlanWeek[];
  today: string;
  plan: OsPlanInfo | null;
  intents?: GymIntents;
}) {
  const inPlan = !!plan && plan.weekNum >= 1 && plan.weekNum <= plan.totalWeeks;
  const laterWeeks = plan && Array.isArray(later) ? later : [];
  const pages = 1 + laterWeeks.length;
  const [wanted, setWanted] = useState(0);
  // A plan change can remove weeks: the page stays in range.
  const page = Math.min(Math.max(wanted, 0), pages - 1);
  const shown = page > 0 ? laterWeeks[page - 1] : null;
  const days = shown ? shown.days : week;
  const top = useRef<HTMLElement>(null);

  const goTo = (next: number) => {
    setWanted(next);
    // After a click on the buttons below the list, the new week starts at the top of the screen.
    const el = top.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
  };

  const range = days.length > 0 ? `${monthDay(days[0].date)} – ${monthDay(days[days.length - 1].date)}` : '';
  const summary = shown
    ? [`Week ${shown.num} of ${plan?.totalWeeks ?? shown.num}`, shown.phase, shown.miles ? `goal ${shown.miles}` : undefined]
    : plan
      ? [
          inPlan ? `Week ${plan.weekNum} of ${plan.totalWeeks}` : plan.weekNum < 1 ? 'The plan has not started' : 'The plan is finished',
          plan.weekPhase,
          plan.weekMiles ? `goal ${plan.weekMiles}` : undefined,
        ]
      : [];
  const pagerLabel = shown ? `Week ${shown.num} · ${range}` : `This week · ${range}`;

  return (
    <section ref={top} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14, scrollMarginTop: 72 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>{shown ? `WEEK ${shown.num} PLAN` : 'THIS WEEK\u2019S PLAN'}</h2>
        {plan ? (
          <>
            <p style={{ margin: 0, fontSize: 19, lineHeight: 1.3, fontWeight: 700, overflowWrap: 'anywhere' }}>{plan.raceName}</p>
            <p style={{ margin: 0, color: T.muted, fontSize: 14, ...nums }}>{summary.filter(Boolean).join(' · ')}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 18px' }}>
              <Link
                href={`/app/plan/${plan.id}`}
                style={{ display: 'inline-flex', alignItems: 'center', minHeight: T.tap, color: T.orangeText, fontSize: 14, fontWeight: 600, textUnderlineOffset: 3 }}
              >
                Open the full plan
              </Link>
              {shown && (
                <button
                  type="button"
                  className="os-text-btn"
                  onClick={() => goTo(0)}
                  style={{ display: 'inline-flex', alignItems: 'center', minHeight: T.tap, padding: 0, border: 0, background: 'transparent', color: T.muted, fontSize: 14, fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}
                >
                  Back to this week
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontWeight: 700 }}>Link a plan to see today&apos;s run</p>
            <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>
              Set <code>OS_PLAN_ID</code> to the id of your plan (the last part of its link), then redeploy.
            </p>
          </>
        )}
      </div>
      {pages > 1 && <WeekPager live label={pagerLabel} page={page} pages={pages} onPage={goTo} />}
      {days.length > 0 && (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {days.map((day) => (
            <PlanDay key={day.date} day={day} isToday={day.date === today} hasPlan={!!plan} intents={intents} />
          ))}
        </ol>
      )}
      {pages > 1 && <WeekPager label={pagerLabel} page={page} pages={pages} onPage={goTo} />}
    </section>
  );
}
