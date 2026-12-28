import type { Metadata } from 'next';
import Link from 'next/link';
import HubBar from '@/app/components/HubBar';
import { STRENGTH_WORKOUTS } from '@/lib/strength';
import StrengthTracker from '@/app/app/plan/[id]/strength/StrengthTracker';
import { SavedWorkoutsLink } from './SavedWorkouts';

export const metadata: Metadata = {
  title: 'Strength session tracker',
  description:
    'A strength session tracker for runners to use mid-workout: tap sets off, log reps and weight, run rest timers, and save a summary image for Strava.',
};

/** Try-it page linked from the home page card. Nothing is sent to the server; /app/strength/new saves workouts without a plan. */
export default function TryStrengthPage() {
  const workout = STRENGTH_WORKOUTS[0];
  return (
    <div style={{ minHeight: '100vh', background: 'var(--c-bg)', color: 'var(--c-text)' }}>
      <HubBar tab="strength" width={560} />
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '1rem 1rem 0', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p style={{ margin: 0, color: 'var(--c-muted)', fontSize: '0.95rem', lineHeight: 1.5 }}>
          You&apos;re trying the tracker with a built-in workout. This session is saved on this device only.{' '}
          <Link href="/app/strength/new" style={{ color: 'var(--c-accent-text)' }}>
            Build your own workout
          </Link>{' '}
          to keep a history. No running plan needed.
        </p>
        <SavedWorkoutsLink style={{ color: 'var(--c-accent-text)', fontSize: '0.95rem' }} />
      </div>
      <StrengthTracker workout={workout} sessions={[]} />
    </div>
  );
}
