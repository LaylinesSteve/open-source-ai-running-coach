'use client';

import { classPlan } from '@/lib/gym';
import type { GymIntents, OsPlanInfo, OsWeekDay, WeekLoad } from '@/lib/os-types';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const NUMS = 'lining-nums tabular-nums';

function hoursMinutes(sec: number): string {
  const min = Math.round(sec / 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}

/** Without a label the dot is decoration (the legend text names it). */
function Dot({ color, filled, label }: { color: string; filled: boolean; label?: string }) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
      style={{
        width: 9,
        height: 9,
        borderRadius: '50%',
        boxSizing: 'border-box',
        border: `1.5px solid ${color}`,
        background: filled ? color : 'transparent',
      }}
    />
  );
}

function DayCell({ day, isToday, intents }: { day: OsWeekDay; isToday: boolean; intents?: GymIntents }) {
  const runs = day.entries.filter((e) => e.kind === 'run');
  const ran = runs.length > 0;
  const loggedMi = runs.reduce((sum, e) => sum + (e.distanceMi ?? 0), 0);
  const plannedMi = day.planned ? parseFloat(day.planned.dist) : NaN;
  const hasPlannedRun = Number.isFinite(plannedMi) && plannedMi > 0;

  // A "0 mi" row has no distance to show, so it shows "Rest" only when the plan says so.
  let runText = '';
  if (hasPlannedRun && day.planned) runText = day.planned.dist.replace(/\s*(mi|miles?)\s*$/i, '');
  else if (ran) runText = loggedMi > 0 ? loggedMi.toFixed(1) : 'Run';
  else if (day.planned && /rest/i.test(`${day.planned.dist} ${day.planned.notes}`)) runText = 'Rest';
  const isMiles = runText !== '' && runText !== 'Rest' && runText !== 'Run';

  const gymDone = day.entries.some((e) => e.kind === 'gym');
  // A class on the schedule gets a ring only when it is planned: the owner said yes, or has a place in StreamFit.
  const gymPlanned = !!day.gym && (intents ? classPlan(day.gym, intents[day.date], !!day.planGym) : day.gymPlan) === 'planned';
  const strengthDone = day.entries.some((e) => e.kind === 'strength');
  const otherDone = day.entries.some((e) => e.kind === 'ride' || e.kind === 'walk' || e.kind === 'other');

  return (
    <div
      aria-current={isToday ? 'date' : undefined}
      style={{
        minWidth: 0,
        minHeight: 78,
        padding: '8px 2px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        background: '#0f0f0f',
        borderRadius: 6,
        borderTop: `2px solid ${isToday ? '#e85d04' : 'transparent'}`,
      }}
    >
      <span style={{ fontSize: '0.72rem', fontWeight: 600, color: isToday ? '#f5f5f5' : '#a3a3a3', letterSpacing: '0.04em' }}>{day.day}</span>
      <span
        style={{
          fontFamily: isMiles ? DISPLAY_FONT : undefined,
          fontSize: isMiles ? '1.2rem' : '0.72rem',
          lineHeight: 1.1,
          minHeight: '1.35rem',
          color: ran ? '#22c55e' : '#737373',
          fontVariantNumeric: NUMS,
          whiteSpace: 'nowrap',
        }}
      >
        {runText}
        {isMiles && <span style={{ fontSize: '0.7rem' }}> mi</span>}
        {ran && (
          <>
            <span aria-hidden="true"> ✓</span>
            <span className="os-sr"> run done</span>
          </>
        )}
      </span>
      <span style={{ display: 'flex', gap: 4, minHeight: 9 }}>
        {gymDone ? (
          <Dot color="#3987e5" filled label="Gym class done" />
        ) : (
          gymPlanned && <Dot color="#3987e5" filled={false} label="Gym class planned" />
        )}
        {strengthDone && <Dot color="#22c55e" filled label="Strength session done" />}
        {otherDone && <Dot color="#737373" filled label="Other activity" />}
      </span>
    </div>
  );
}

function Total({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: '0.72rem', color: '#a3a3a3' }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: DISPLAY_FONT, fontSize: '1.4rem', lineHeight: 1.1, fontVariantNumeric: NUMS }}>
        {value}
        {unit && <span style={{ fontSize: '0.85rem', color: '#a3a3a3' }}> {unit}</span>}
      </dd>
    </div>
  );
}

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
    <section style={{ background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <style>{`
        .os-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
      `}</style>
      <h2 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontWeight: 400, fontSize: '1.4rem', letterSpacing: '0.03em' }}>THIS WEEK</h2>
      {week.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
          {week.map((day) => (
            <DayCell key={day.date} day={day} isToday={day.date === today} intents={intents} />
          ))}
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: '0.72rem', color: '#737373' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Dot color="#3987e5" filled /> Gym done
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Dot color="#3987e5" filled={false} /> Class planned
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Dot color="#22c55e" filled /> Strength
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Dot color="#737373" filled /> Other
        </span>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, margin: 0, paddingTop: 12, borderTop: '1px solid #262626' }}>
        <Total
          label="Run"
          value={runMi.toFixed(1)}
          unit={plan?.weekMiles ? `of ${plan.weekMiles}` : 'mi'}
        />
        <Total label="Gym" value={String(load?.gymSessions ?? 0)} />
        <Total label="Strength" value={String(load?.strengthSessions ?? 0)} />
        <Total label="Time" value={hoursMinutes(load?.totalSec ?? 0)} />
      </dl>
    </section>
  );
}
