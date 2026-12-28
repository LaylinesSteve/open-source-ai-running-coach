import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getStrengthRecord } from '@/lib/store';
import { findWorkout, isBuiltInWorkout } from '@/lib/strength';
import HubBar from '@/app/components/HubBar';
import WorkoutEditor from '@/app/app/plan/[id]/strength/edit/WorkoutEditor';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Edit strength workout',
  robots: { index: false },
};

export default async function EditStandaloneWorkoutPage({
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

  // No ?workout= starts a blank workout. A built-in opens as a copy, since built-ins can't be changed.
  const source = findWorkout(record.strengthWorkouts, workoutId);

  return (
    <div style={{ minHeight: '100vh', background: 'var(--c-bg)', color: 'var(--c-text)' }}>
      <HubBar tab="strength" width={560} />
      <WorkoutEditor
        pageUrl={`/app/strength/${id}`}
        apiUrl={`/api/strength/${id}`}
        initial={source}
        isOwn={!!source && !isBuiltInWorkout(source.id)}
        aiEnabled={!!process.env.GEMINI_API_KEY}
      />
    </div>
  );
}
