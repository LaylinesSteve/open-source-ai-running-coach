'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { GymLevel, OsSnapshot } from '@/lib/os-types';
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

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 style={{ margin: 0, fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.1em', color: '#737373' }}>{label}</h2>
      {children}
    </section>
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
}: {
  snapshot: OsSnapshot;
  level: GymLevel;
  onLevel: (l: GymLevel) => void;
}) {
  const { plan, plannedToday, gymToday, status } = snapshot;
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

      <Block label="GYM">
        {gymToday ? (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px' }}>
              <span style={{ fontFamily: DISPLAY_FONT, fontSize: '1.75rem', lineHeight: 1, letterSpacing: '0.02em', fontVariantNumeric: 'lining-nums tabular-nums' }}>
                {clock(gymToday.startLocal)}
              </span>
              <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{gymToday.name}</span>
              {gymToday.durationMin > 0 && (
                <span style={{ color: '#a3a3a3', fontSize: '0.9rem', fontVariantNumeric: 'lining-nums tabular-nums' }}>{gymToday.durationMin} min</span>
              )}
              {gymToday.attended && <Done>Done</Done>}
            </div>
            <GymWorkout gymClass={gymToday} level={level} onLevel={onLevel} />
          </>
        ) : status.gym.configured ? (
          <p style={muted}>No class on the schedule today.</p>
        ) : (
          <p style={muted}>Connect your gym below.</p>
        )}
      </Block>
    </div>
  );
}
