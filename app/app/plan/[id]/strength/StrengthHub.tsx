import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import type { StrengthSession, StrengthWorkout } from '@/lib/strength';
import { findWorkout, workoutsForPlan } from '@/lib/strength';
import StrengthTracker from './StrengthTracker';

const chip = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 40,
  padding: '0 14px',
  borderRadius: 999,
  fontSize: '0.9rem',
  textDecoration: 'none',
  fontWeight: 600,
} as const;

/**
 * The strength page body: a row of links, the workout list, and the tracker for
 * one workout. A running plan and a standalone strength record both use it; only
 * the URLs and the back link differ.
 */
export default function StrengthHub({
  pageUrl,
  apiUrl,
  owner,
  back,
  custom,
  log = [],
  workoutId,
  label,
  note,
}: {
  /** This page, e.g. /app/plan/abc/strength. The editor is at pageUrl + /edit. */
  pageUrl: string;
  /** The strength API of the plan or record. Sessions save with PUT to this URL. */
  apiUrl: string;
  /** Id of the plan or record, for the tracker's device copy. */
  owner: string;
  back: { href: string; label: string };
  /** Workouts built for this plan or record. */
  custom?: StrengthWorkout[];
  log?: StrengthSession[];
  /** The ?workout= the page was opened with. */
  workoutId?: string;
  /** Shown on the summary image, e.g. the race name. */
  label?: string;
  /** Optional text under the links. */
  note?: ReactNode;
}) {
  const workouts = workoutsForPlan(custom);
  // No workout asked for: open the one logged most recently, else the first in the list.
  const lastLogged = log.length ? log.reduce((a, b) => (b.date >= a.date ? b : a)).workoutId : null;
  const workout = findWorkout(custom, workoutId) ?? findWorkout(custom, lastLogged) ?? workouts[0];
  if (!workout) redirect(back.href);
  const sessions = log.filter((s) => s.workoutId === workout.id);

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', color: '#f5f5f5' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '1rem 1rem 0', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
          <Link href={back.href} style={{ ...chip, borderRadius: 8, background: '#262626', color: '#f5f5f5', fontWeight: 500 }}>
            {back.label}
          </Link>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Link
              href={`${pageUrl}/edit?workout=${encodeURIComponent(workout.id)}`}
              style={{ ...chip, borderRadius: 8, border: '1px solid #404040', color: '#f5f5f5' }}
            >
              Edit workout
            </Link>
            <Link href={`${pageUrl}/edit`} style={{ ...chip, borderRadius: 8, background: '#e85d04', color: '#fff' }}>
              New workout
            </Link>
          </div>
        </div>
        {note}
        {workouts.length > 1 && (
          <nav aria-label="Workouts" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {workouts.map((w) => {
              const active = w.id === workout.id;
              return (
                <Link
                  key={w.id}
                  href={`${pageUrl}?workout=${encodeURIComponent(w.id)}`}
                  aria-current={active ? 'page' : undefined}
                  style={{
                    ...chip,
                    border: `1px solid ${active ? '#f5f5f5' : '#404040'}`,
                    background: active ? '#f5f5f5' : 'transparent',
                    color: active ? '#0a0a0a' : '#a3a3a3',
                  }}
                >
                  {w.title}
                </Link>
              );
            })}
          </nav>
        )}
      </div>
      {/* Keyed by workout so switching workouts loads that workout's session instead of reusing this one's state. */}
      <StrengthTracker key={workout.id} saveTo={{ url: apiUrl, owner }} workout={workout} sessions={sessions} planLabel={label} />
    </div>
  );
}
