import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getStrengthRecord } from '@/lib/store';
import StrengthHub from '@/app/app/plan/[id]/strength/StrengthHub';
import { RememberWorkouts } from '../SavedWorkouts';

/** The session log changes while the page is open, so never serve it from cache. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My strength workouts',
  robots: { index: false },
};

/** Strength workouts and sessions for an athlete with no running plan. */
export default async function StandaloneStrengthPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ workout?: string }>;
}) {
  const { id } = await params;
  const { workout: workoutId } = await searchParams;
  const record = await getStrengthRecord(id);
  if (!record) redirect('/app/strength/new');

  return (
    <StrengthHub
      pageUrl={`/app/strength/${id}`}
      apiUrl={`/api/strength/${id}`}
      owner={id}
      back={{ href: '/app/os', label: '← Athlete OS' }}
      custom={record.strengthWorkouts}
      log={record.strengthLog}
      workoutId={workoutId}
      note={
        <p style={{ margin: 0, color: 'var(--c-muted)', fontSize: '0.9rem', lineHeight: 1.5 }}>
          <RememberWorkouts id={id} />
          Bookmark this page. Its link is how you get back to your workouts and sessions.
        </p>
      }
    />
  );
}
