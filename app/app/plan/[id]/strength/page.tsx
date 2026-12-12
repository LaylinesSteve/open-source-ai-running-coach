import { redirect } from 'next/navigation';
import { getPlan } from '@/lib/store';
import { canAccessPlan } from '@/lib/auth';
import StrengthHub from './StrengthHub';

/** The session log changes while the page is open, so never serve it from cache. */
export const dynamic = 'force-dynamic';

export default async function StrengthPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ workout?: string }>;
}) {
  const { id } = await params;
  const { workout: workoutId } = await searchParams;
  if (!(await canAccessPlan(id))) {
    redirect(`/app/unlock?next=${encodeURIComponent(`/app/plan/${id}/strength`)}`);
  }
  const plan = await getPlan(id);
  if (!plan) redirect('/app/form');

  return (
    <StrengthHub
      pageUrl={`/app/plan/${id}/strength`}
      apiUrl={`/api/plan/${id}/strength`}
      owner={id}
      back={{ href: `/app/plan/${id}`, label: '← Back to plan' }}
      custom={plan.strengthWorkouts}
      log={plan.strengthLog}
      workoutId={workoutId}
      label={plan.raceName}
    />
  );
}
