'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { classPlan } from '@/lib/gym';
import type { GymClass, GymIntent, GymLevel, OsSnapshot } from '@/lib/os-types';
import GymWorkout from './GymWorkout';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const muted = { margin: 0, color: '#a3a3a3', fontSize: '0.92rem' } as const;

/** "05:30" to "5:30 AM". */
function clock(hm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm);
  if (!m) return hm;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

function Block({ label, tag, children }: { label: string; tag?: string; children: ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.1em', color: '#737373' }}>{label}</h2>
        {tag && (
          <span style={{ padding: '2px 8px', borderRadius: 999, border: '1px solid #404040', color: '#a3a3a3', fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.04em' }}>
            {tag}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

/** The time, the name and the length of a class on one line. */
function ClassHead({ gymClass, quiet, children }: { gymClass: GymClass; quiet?: boolean; children?: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px' }}>
      <span style={{ fontFamily: DISPLAY_FONT, fontSize: quiet ? '1.4rem' : '1.75rem', lineHeight: 1, letterSpacing: '0.02em', fontVariantNumeric: 'lining-nums tabular-nums', color: quiet ? '#d4d4d4' : undefined }}>
        {clock(gymClass.startLocal)}
      </span>
      <span style={{ fontWeight: 600, overflowWrap: 'anywhere', color: quiet ? '#d4d4d4' : undefined }}>{gymClass.name}</span>
      {gymClass.durationMin > 0 && (
        <span style={{ color: '#a3a3a3', fontSize: '0.9rem', fontVariantNumeric: 'lining-nums tabular-nums' }}>{gymClass.durationMin} min</span>
      )}
      {children}
    </div>
  );
}

function ChoiceButton({
  children,
  primary,
  quiet,
  disabled,
  onClick,
}: {
  children: ReactNode;
  primary?: boolean;
  quiet?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="os-choice"
      disabled={disabled}
      onClick={onClick}
      style={{
        flex: quiet ? '0 0 auto' : '1 1 0',
        minHeight: 40,
        padding: '0 14px',
        borderRadius: 8,
        border: `1px solid ${primary ? '#e85d04' : '#404040'}`,
        background: primary ? 'rgba(232, 93, 4, 0.14)' : 'transparent',
        color: primary ? '#f5f5f5' : '#a3a3a3',
        fontSize: '0.85rem',
        fontWeight: 600,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.6 : 1,
      }}
    >
      {children}
    </button>
  );
}

function Done({ children }: { children: ReactNode }) {
  return (
    <span style={{ color: '#22c55e', fontSize: '0.9rem', fontWeight: 600, fontVariantNumeric: 'lining-nums tabular-nums' }}>
      <span aria-hidden="true">✓ </span>
      {children}
    </span>
  );
}

export default function TodayCard({
  snapshot,
  level,
  onLevel,
  intent,
  onIntent,
  intentBusy,
  intentError,
}: {
  snapshot: OsSnapshot;
  level: GymLevel;
  onLevel: (l: GymLevel) => void;
  /** The owner's choice for today's class, with a click that is not saved yet. */
  intent?: GymIntent;
  /** null removes the choice. */
  onIntent?: (next: GymIntent | null) => void;
  intentBusy?: boolean;
  intentError?: string;
}) {
  const { plan, plannedToday, gymToday, status } = snapshot;
  // A class in today's log is done. Else the owner's choice, then the place in StreamFit, decide.
  const logged = !!gymToday && snapshot.entries.some((e) => e.date === snapshot.today && e.gym?.id === gymToday.id);
  const gymPlan = gymToday ? (logged ? 'done' : classPlan(gymToday, intent, !!snapshot.gymPlanDates?.includes(snapshot.today))) : null;
  const choose = (next: GymIntent | null) => onIntent?.(next);
  const runsToday = snapshot.entries.filter((e) => e.date === snapshot.today && e.kind === 'run');
  const runMiles = runsToday.reduce((sum, e) => sum + (e.distanceMi ?? 0), 0);
  const ranToday = runsToday.length > 0;
  const planLink = plan && (
    <Link href={`/app/plan/${plan.id}`} style={{ color: '#e85d04', fontSize: '0.9rem', alignSelf: 'flex-start', padding: '8px 0' }}>
      Open plan
    </Link>
  );

  return (
    <div style={{ background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Block label="RUN">
        {plannedToday ? (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px' }}>
              <span style={{ fontFamily: DISPLAY_FONT, fontSize: '2.5rem', lineHeight: 1, letterSpacing: '0.02em', fontVariantNumeric: 'lining-nums tabular-nums' }}>
                {plannedToday.dist}
              </span>
              {plannedToday.long && (
                <span style={{ padding: '3px 8px', borderRadius: 999, border: '1px solid #e85d04', color: '#e85d04', fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em' }}>
                  LONG RUN
                </span>
              )}
              {ranToday && <Done>{runMiles > 0 ? `${runMiles.toFixed(1)} mi logged` : 'Run logged'}</Done>}
            </div>
            {plannedToday.notes && <p style={{ margin: 0, color: '#f5f5f5', whiteSpace: 'pre-wrap' }}>{plannedToday.notes}</p>}
            {plannedToday.coachTip && <p style={{ ...muted, whiteSpace: 'pre-wrap' }}>{plannedToday.coachTip}</p>}
            {planLink}
          </>
        ) : plan ? (
          <>
            <p style={muted}>No run planned today.</p>
            {ranToday && <Done>{runMiles > 0 ? `${runMiles.toFixed(1)} mi logged` : 'Run logged'}</Done>}
            {planLink}
          </>
        ) : (
          <>
            <p style={{ margin: 0 }}>Link a plan to see today&apos;s run</p>
            <p style={muted}>
              Set <code>OS_PLAN_ID</code> to the id of your plan (the last part of its link), then redeploy.
            </p>
            {ranToday && <Done>{runMiles > 0 ? `${runMiles.toFixed(1)} mi logged` : 'Run logged'}</Done>}
          </>
        )}
      </Block>

      <div style={{ borderTop: '1px solid #262626' }} />

      <style>{`
        .os-choice:hover:not(:disabled) { border-color: #737373; }
        .os-gym-optional > summary { cursor: pointer; }
        .os-gym-optional > summary:hover { color: #f5f5f5; }
      `}</style>
      {gymToday && gymPlan === 'available' ? (
        // On the schedule only: not a session of the day until the owner says so.
        <Block label="AT THE GYM TODAY" tag="optional">
          <ClassHead gymClass={gymToday} quiet />
          <details className="os-gym-optional">
            <summary style={{ color: '#a3a3a3', fontSize: '0.88rem', padding: '10px 0', minHeight: 40 }}>Show the workout</summary>
            <div style={{ paddingTop: 4 }}>
              <GymWorkout gymClass={gymToday} level={level} onLevel={onLevel} />
            </div>
          </details>
          {onIntent && (
            <div role="group" aria-label="Are you going to this class?" style={{ display: 'flex', gap: 6 }}>
              <ChoiceButton primary disabled={intentBusy} onClick={() => choose('yes')}>
                I&apos;m going
              </ChoiceButton>
              <ChoiceButton disabled={intentBusy} onClick={() => choose('no')}>
                Not going
              </ChoiceButton>
            </div>
          )}
        </Block>
      ) : gymToday && gymPlan === 'declined' ? (
        <Block label="GYM">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <p style={{ ...muted, overflowWrap: 'anywhere', minWidth: 0 }}>Not going to {gymToday.name} today</p>
            {onIntent && (
              <ChoiceButton quiet disabled={intentBusy} onClick={() => choose(null)}>
                Undo
              </ChoiceButton>
            )}
          </div>
        </Block>
      ) : (
        <Block label="GYM" tag={gymToday && gymPlan === 'planned' && gymToday.registered ? 'registered' : undefined}>
          {gymToday ? (
            <>
              <ClassHead gymClass={gymToday}>{gymPlan === 'done' && <Done>Done</Done>}</ClassHead>
              <GymWorkout gymClass={gymToday} level={level} onLevel={onLevel} />
              {gymPlan === 'planned' && onIntent && (
                <div style={{ display: 'flex' }}>
                  <ChoiceButton quiet disabled={intentBusy} onClick={() => choose('no')}>
                    Not going
                  </ChoiceButton>
                </div>
              )}
            </>
          ) : status.gym.configured ? (
            <p style={muted}>No class on the schedule today.</p>
          ) : (
            <p style={muted}>Connect your gym below.</p>
          )}
        </Block>
      )}
      {intentError && (
        <p role="alert" style={{ margin: 0, color: '#f87171', fontSize: '0.9rem' }}>
          {intentError}
        </p>
      )}
    </div>
  );
}
