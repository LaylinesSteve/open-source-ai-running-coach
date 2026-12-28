import type { Metadata } from 'next';
import Link from 'next/link';
import HubBar from '@/app/components/HubBar';
import { SavedWorkoutsLink, StartWorkoutsButton } from '../SavedWorkouts';

export const metadata: Metadata = {
  title: 'Build a strength workout',
  description:
    'Build your own strength workout for running, with or without a training plan. Describe it to the AI coach or build it by hand, then track it set by set.',
};

/** Entry point for strength work without a running plan. */
export default function NewStrengthPage() {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--c-bg)', color: 'var(--c-text)' }}>
      <HubBar tab="strength" width={560} />
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '1rem 1rem 2rem', display: 'flex', flexDirection: 'column', gap: 16, lineHeight: 1.5 }}>
        <h1 style={{ margin: 0, fontFamily: '"Bebas Neue", sans-serif', fontSize: 40, lineHeight: 1, letterSpacing: '0.03em', fontWeight: 400 }}>
          Build your own strength workout
        </h1>
        <p style={{ margin: 0, color: 'var(--c-muted)' }}>
          No running plan needed. Tell the AI coach what equipment and time you have, or build the workout by hand. Then use the tracker mid-workout to tick off sets, log reps and weight, and keep a history.
        </p>
        <p style={{ margin: 0, color: 'var(--c-muted)' }}>
          Your workouts get their own private page. There&apos;s no sign-up, so bookmark that page to come back to it.
        </p>
        <StartWorkoutsButton />
        <SavedWorkoutsLink style={{ color: 'var(--c-accent-text)' }} />
        <p style={{ margin: 0, color: 'var(--c-faint)', fontSize: '0.9rem' }}>
          Training for a race?{' '}
          <Link href="/app/form" style={{ color: 'var(--c-muted)' }}>
            Create a running plan
          </Link>{' '}
          and your strength sessions live alongside it.
        </p>
      </div>
    </div>
  );
}
