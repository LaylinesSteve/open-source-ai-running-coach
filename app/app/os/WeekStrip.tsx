'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { classPlan } from '@/lib/gym';
import type { GymIntents, GymPick, GymPicks, GymPlan, OsPlanInfo, OsPlanWeek, OsWeekDay, WeekLoad } from '@/lib/os-types';
import BuildChart, { buildBars } from './BuildChart';
import { clock, pill } from './GymWorkout';
import { SERIES_COLOR, T, buttonPrimary, buttonSecondary, card, cardTitle, eyebrow } from './theme';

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

function DayCell({ day, isToday, isPast, intents, ownGymDays }: { day: OsWeekDay; isToday: boolean; isPast: boolean; intents?: GymIntents; ownGymDays?: boolean }) {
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
  // A class with a yes, or a gym day of the athlete's own with a yes.
  const gymPlanned = gymPlanOf(day, intents) === 'planned' || (!!ownGymDays && !day.gym && !isPast && intents?.[day.date] === 'yes');
  const strengthDone = day.entries.some((e) => e.kind === 'strength');
  const otherDone = day.entries.some((e) => e.kind === 'yoga' || e.kind === 'ride' || e.kind === 'walk' || e.kind === 'other');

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
          gymPlanned && <Dot color={SERIES_COLOR.gym} filled={false} label={day.gym ? 'Gym class planned' : 'Gym planned'} />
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
  goalMiles,
  ownGymDays,
}: {
  ownGymDays?: boolean;
  /** The week goal in miles of a user with no plan. */
  goalMiles?: number;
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
            <DayCell key={day.date} day={day} isToday={day.date === today} isPast={day.date < today} intents={intents} ownGymDays={ownGymDays} />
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
        <Total label="Run" value={runMi.toFixed(1)} unit={plan?.weekMiles ? `of ${plan.weekMiles}` : goalMiles ? `of ${goalMiles} mi` : 'mi'} />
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

/** The state of the miles form of one day. Absent: the day cannot be changed. */
interface DayEdit {
  open: boolean;
  value: string;
  saving: boolean;
  error: string;
  /** Another day is open or a save is in progress. */
  locked: boolean;
  onOpen: () => void;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

const linkButton = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: T.tap,
  padding: '0 4px',
  border: 0,
  background: 'transparent',
  color: T.orangeText,
  fontSize: 14,
  fontWeight: 600,
  textDecoration: 'underline',
  textUnderlineOffset: 3,
  cursor: 'pointer',
} as const;

/** The miles of one day as a small form: a number, Save and Cancel. */
function MilesForm({ day, edit }: { day: OsWeekDay; edit: DayEdit }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    edit.onSave();
  };
  const id = `os-miles-${day.date}`;
  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <label htmlFor={id} className="os-sr">
          Miles for {day.day} {monthDay(day.date)}
        </label>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          autoFocus
          value={edit.value}
          // Read-only, not disabled: the field keeps the keyboard focus during the save.
          readOnly={edit.saving}
          onChange={(e) => edit.onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') edit.onCancel();
          }}
          aria-invalid={edit.error ? true : undefined}
          aria-describedby={edit.error ? `${id}-error` : undefined}
          style={{ width: 76, minHeight: T.tap, padding: '0 10px', borderRadius: T.radiusSm, border: `1px solid ${T.lineStrong}`, background: T.bg, color: T.text, fontSize: 16, ...nums }}
        />
        <span style={{ color: T.muted }}>mi</span>
        <button type="submit" className="os-btn" disabled={edit.saving || edit.locked} style={{ ...buttonPrimary, padding: '0 14px', fontSize: 14, opacity: edit.saving || edit.locked ? 0.6 : 1 }}>
          {edit.saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="os-btn" disabled={edit.saving} onClick={edit.onCancel} style={{ ...buttonSecondary, padding: '0 14px', fontSize: 14 }}>
          Cancel
        </button>
      </div>
      <span style={{ color: T.muted, fontSize: 12 }}>Enter 0 for a rest day. The goal of the week changes by the same miles.</span>
      {edit.error && (
        <span id={`${id}-error`} role="alert" style={{ color: T.redText, fontSize: 14 }}>
          {edit.error}
        </span>
      )}
    </form>
  );
}

/** ownGym: the athlete has gym days of their own, and this day is today or later with no gym session in the log. */
function PlanDay({ day, isToday, hasPlan, intents, pick, edit, ownGym }: { day: OsWeekDay; isToday: boolean; hasPlan: boolean; intents?: GymIntents; pick?: GymPick; edit?: DayEdit; ownGym?: boolean }) {
  const gymPlan = gymPlanOf(day, intents);
  const dayOfMonth = Number(day.date.slice(8)) || '';
  const editButton = edit && !edit.open && (
    <button type="button" id={`os-miles-edit-${day.date}`} className="os-text-btn" disabled={edit.locked} onClick={edit.onOpen} style={{ ...linkButton, marginLeft: 6, opacity: edit.locked ? 0.5 : 1 }}>
      Edit<span className="os-sr"> the miles of {day.day} {monthDay(day.date)}</span>
    </button>
  );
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
            {edit?.open ? (
              <MilesForm day={day} edit={edit} />
            ) : day.planned ? (
              <>
                <strong>{day.planned.dist}</strong>
                {day.planned.long && <span style={{ ...pill, marginLeft: 8, background: T.orangeTint, color: T.orangeText, border: isToday ? `1px solid ${T.orange}` : undefined }}>LONG RUN</span>}
                {editButton}
                {day.planned.notes && <span style={{ display: 'block', color: T.muted, whiteSpace: 'pre-wrap' }}>{day.planned.notes}</span>}
              </>
            ) : (
              <>
                <span style={{ color: T.muted }}>No run planned</span>
                {editButton}
              </>
            )}
          </PlanLine>
        )}
        {/* One of the athlete's own gym days, with no class on a schedule. */}
        {!day.gym && ownGym && (intents?.[day.date] === 'yes' || pick?.pick) && (
          <PlanLine label="Gym">
            {intents?.[day.date] === 'yes' ? (
              <span>
                Gym day<span style={{ color: T.muted }}> · planned</span>
              </span>
            ) : (
              <span style={{ color: T.greenText, fontWeight: 600 }}>Good gym day: {(pick?.reason ?? '').charAt(0).toLowerCase() + (pick?.reason ?? '').slice(1)}</span>
            )}
          </PlanLine>
        )}
        {day.gym && gymPlan === 'available' && pick ? (
          pick.pick ? (
            // A gym day that the app suggests: the class, then the reason.
            <PlanLine label="Gym">
              {clock(day.gym.startLocal)} {day.gym.name}
              <span style={{ display: 'block', color: T.greenText, fontWeight: 600 }}>Good gym day: {pick.reason.charAt(0).toLowerCase() + pick.reason.slice(1)}</span>
            </PlanLine>
          ) : (
            // Not a gym day of this week: a small grey line with no label.
            <span style={{ paddingLeft: hasPlan ? 60 : 0, color: T.muted, fontSize: 13, overflowWrap: 'anywhere', ...nums }}>
              Class: {clock(day.gym.startLocal)} {day.gym.name}
            </span>
          )
        ) : day.gym && gymPlan && (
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

/** The miles of a plan row as a number for the form: "5 mi" gives "5", "Rest" gives "0". */
function milesOf(day: OsWeekDay): string {
  const m = day.planned ? parseFloat(day.planned.dist) : NaN;
  return Number.isFinite(m) && m > 0 ? String(m) : '0';
}

/**
 * The Plan tab: one week as a list. Each day has the planned run, the state of the gym class and the logged sessions.
 * The first page is the current week. The pages before it are the past weeks of the plan, the pages after it the later weeks.
 * The miles of a day that is not over can be changed in place.
 */
export function WeekPlan({
  week,
  past,
  later,
  today,
  plan,
  intents,
  picks,
  busy,
  onSaving,
  goalMiles,
  onBuildPlan,
  ownGymDays,
}: {
  /** The athlete picked gym days of their own in the setup (no class schedule). */
  ownGymDays?: boolean;
  /** Opens the plan builder. Only for a signed-in user with no plan. */
  onBuildPlan?: () => void;
  /** Set for a signed-in user with no plan: the week goal in miles, or 0 when there is none. Absent for the owner. */
  goalMiles?: number;
  /** The gym days that the app suggests, by date. */
  picks?: GymPicks;
  week: OsWeekDay[];
  /** The plan weeks before the current week. */
  past?: OsPlanWeek[];
  /** The plan weeks after the current week. */
  later?: OsPlanWeek[];
  today: string;
  plan: OsPlanInfo | null;
  intents?: GymIntents;
  /** A sync or a plan change is in progress: the miles cannot be changed now. */
  busy?: boolean;
  /** Tells the page that a save or an Undo of this card is in progress. */
  onSaving?: (saving: boolean) => void;
}) {
  const router = useRouter();
  const inPlan = !!plan && plan.weekNum >= 1 && plan.weekNum <= plan.totalWeeks;
  const pastWeeks = plan && Array.isArray(past) ? past : [];
  const laterWeeks = plan && Array.isArray(later) ? later : [];
  // 0 is the current week. A negative number is a past week.
  const [wanted, setWanted] = useState(0);
  // A plan change can remove weeks: the page stays in range.
  const offset = Math.min(Math.max(wanted, -pastWeeks.length), laterWeeks.length);
  const shown = offset < 0 ? pastWeeks[pastWeeks.length + offset] : offset > 0 ? laterWeeks[offset - 1] : null;
  const days = shown ? shown.days : week;
  const top = useRef<HTMLElement>(null);

  const [editDate, setEditDate] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [saving, setSavingState] = useState(false);
  const setSaving = (next: boolean) => {
    setSavingState(next);
    onSaving?.(next);
  };
  const [editError, setEditError] = useState('');
  /** The last saved change of this visit, for the note and Undo. */
  const [saved, setSaved] = useState<{ text: string; undoAt: string | null } | null>(null);
  const [savedError, setSavedError] = useState('');

  /** Closes the miles form. With 'refocus', the keyboard focus goes back to the Edit link of that day. */
  const closeEdit = (refocus = false) => {
    const date = editDate;
    setEditDate(null);
    setEditError('');
    if (refocus && date) requestAnimationFrame(() => document.getElementById(`os-miles-edit-${date}`)?.focus());
  };

  const goTo = (next: number) => {
    setWanted(next);
    closeEdit();
    // After a click on the buttons below the list, the new week starts at the top of the screen.
    const el = top.current;
    // On a phone the bar covers the top of the screen. The scroll padding of the page is the space that it takes.
    const covered = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    if (el && el.getBoundingClientRect().top < covered) el.scrollIntoView({ block: 'start' });
  };

  async function saveMiles(day: OsWeekDay) {
    if (!plan || saving || busy) return;
    const text = editValue.trim().replace(',', '.');
    const miles = text === '' ? NaN : Number(text);
    if (!Number.isFinite(miles) || miles < 0 || miles > 100) {
      setEditError('Enter a number from 0 to 100.');
      return;
    }
    setEditError('');
    setSavedError('');
    setSaving(true);
    try {
      const res = await fetch(`/api/plan/${plan.id}/day`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: day.date, miles, today }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; changed?: boolean; undoAt?: string } | null;
      if (!res.ok) {
        setEditError(data?.error || 'The day did not change. Try again.');
      } else {
        if (data?.changed) setSaved({ text: `${day.day} ${monthDay(day.date)} is now ${Math.round(miles * 10) / 10} mi.`, undoAt: data.undoAt ?? null });
        closeEdit(true);
        router.refresh();
      }
    } catch {
      setEditError('The day did not change. Check your connection and try again.');
    }
    setSaving(false);
  }

  async function undo() {
    if (!plan || !saved?.undoAt || saving || busy) return;
    setSavedError('');
    setSaving(true);
    try {
      const res = await fetch(`/api/plan/${plan.id}/weeks`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restoreAt: saved.undoAt, onlyIfNewest: true }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setSavedError(data?.error || 'Undo did not work. Open the full plan to restore a version.');
        // 409: the plan changed after this change, so this Undo is over.
        if (res.status === 409) setSaved({ text: saved.text, undoAt: null });
      } else {
        setSaved({ text: 'The change is undone.', undoAt: null });
        router.refresh();
      }
    } catch {
      setSavedError('Undo did not work. Check your connection and try again.');
    }
    setSaving(false);
  }

  /** The miles form of a day. Only a day of the plan that is not over, and not race day, can be changed. */
  const editOf = (day: OsWeekDay): DayEdit | undefined => {
    if (!plan || day.date < today || day.date === plan.raceDate) return undefined;
    // Today with a session in the log is closed: the week's balance counts it as done.
    if (day.date === today && day.entries.length > 0) return undefined;
    if (!shown && !inPlan) return undefined;
    const open = editDate === day.date;
    return {
      open,
      value: editValue,
      saving,
      error: open ? editError : '',
      locked: saving || !!busy,
      onOpen: () => {
        setEditDate(day.date);
        setEditValue(milesOf(day));
        setEditError('');
      },
      onChange: setEditValue,
      onSave: () => void saveMiles(day),
      onCancel: () => closeEdit(true),
    };
  };

  const range = days.length > 0 ? `${monthDay(days[0].date)} – ${monthDay(days[days.length - 1].date)}` : '';
  const ranMi = days.reduce((sum, d) => sum + d.entries.reduce((s, e) => s + (e.kind === 'run' ? e.distanceMi ?? 0 : 0), 0), 0);
  // The header of the card, by weight: the week number, the mileage goal, the phase, then the race.
  const weekTitle = shown
    ? `WEEK ${shown.num} OF ${plan?.totalWeeks ?? shown.num}`
    : plan && inPlan
      ? `WEEK ${plan.weekNum} OF ${plan.totalWeeks}`
      : 'THIS WEEK\u2019S PLAN';
  const goalText = shown ? shown.miles : inPlan ? plan?.weekMiles : undefined;
  const ranText = offset < 0 ? `ran ${ranMi.toFixed(1)} mi` : '';
  // Without a goal the line starts with the run miles, so it starts with a capital letter.
  const goalLine = goalText ? [`Goal ${goalText}`, ranText].filter(Boolean).join(' · ') : ranText.replace(/^r/, 'R');
  const phaseLine = shown ? shown.phase : plan ? (inPlan ? plan.weekPhase : plan.weekNum < 1 ? 'The plan has not started' : 'The plan is finished') : undefined;
  const pages = pastWeeks.length + 1 + laterWeeks.length;
  const page = pastWeeks.length + offset;
  const pagerLabel = shown ? `Week ${shown.num} · ${range}` : `This week · ${range}`;
  const toOffset = (next: number) => goTo(next - pastWeeks.length);

  return (
    <>
    {plan && <BuildChart bars={buildBars(week, pastWeeks, laterWeeks, plan)} raceName={plan.raceName} offset={offset} onSelect={goTo} />}
    <section ref={top} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14, scrollMarginTop: 72 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={{ ...cardTitle, fontSize: 30, ...nums }}>{weekTitle}</h2>
        {plan ? (
          <>
            {goalLine && <p style={{ margin: 0, fontSize: 19, lineHeight: 1.3, fontWeight: 700, overflowWrap: 'anywhere', ...nums }}>{goalLine}</p>}
            {phaseLine && <p style={{ margin: 0, color: T.text, fontSize: 15 }}>{phaseLine}</p>}
            <p style={{ margin: 0, color: T.muted, fontSize: 13, overflowWrap: 'anywhere' }}>{plan.raceName}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 18px' }}>
              <Link
                href={`/app/plan/${plan.id}`}
                style={{ display: 'inline-flex', alignItems: 'center', minHeight: T.tap, color: T.orangeText, fontSize: 14, fontWeight: 600, textUnderlineOffset: 3 }}
              >
                Open the full plan
              </Link>
              {shown && (
                <button type="button" className="os-text-btn" onClick={() => goTo(0)} style={{ ...linkButton, padding: 0, color: T.muted }}>
                  Back to this week
                </button>
              )}
            </div>
          </>
        ) : goalMiles !== undefined ? (
          <>
            <p style={{ margin: 0, fontSize: 19, lineHeight: 1.3, fontWeight: 700, ...nums }}>{goalMiles ? `Goal ${goalMiles} mi · ran ${ranMi.toFixed(1)} mi` : 'No plan yet'}</p>
            <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>Your plan is the next step. Until then, your week goal keeps you on track.</p>
            {onBuildPlan && (
              <button type="button" className="os-btn" onClick={onBuildPlan} style={{ ...buttonPrimary, alignSelf: 'flex-start', marginTop: 6 }}>
                Build my plan
              </button>
            )}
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
      {(saved || savedError) && (
        <p role="status" style={{ margin: 0, padding: '6px 12px', borderRadius: T.radiusSm, background: savedError ? T.redTint : T.greenTint, color: T.text, fontSize: 14, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 10px' }}>
          <span style={{ minWidth: 0, overflowWrap: 'anywhere', padding: '6px 0' }}>{savedError || saved?.text}</span>
          {saved?.undoAt && (
            <button type="button" className="os-text-btn" disabled={saving || !!busy} onClick={() => void undo()} style={{ ...linkButton, color: T.text }}>
              Undo
            </button>
          )}
        </p>
      )}
      {pages > 1 && <WeekPager live label={pagerLabel} page={page} pages={pages} onPage={toOffset} />}
      {days.length > 0 && (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {days.map((day) => (
            <PlanDay
              key={day.date}
              day={day}
              isToday={day.date === today}
              hasPlan={!!plan}
              intents={intents}
              pick={picks?.[day.date]}
              edit={editOf(day)}
              ownGym={!!ownGymDays && day.date >= today && !day.entries.some((e) => e.kind === 'gym' || e.kind === 'strength')}
            />
          ))}
        </ol>
      )}
      {pages > 1 && <WeekPager label={pagerLabel} page={page} pages={pages} onPage={toOffset} />}
    </section>
    </>
  );
}
