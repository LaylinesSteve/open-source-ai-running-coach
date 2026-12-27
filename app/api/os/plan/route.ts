import { NextResponse } from 'next/server';
import { trainingFindings } from '@/lib/findings';
import { aiBudgetLeft, osRoute } from '@/lib/os-access';
import { currentActor } from '@/lib/os-actor';
import { loadLogEntries, osToday } from '@/lib/os-data';
import { getOnboard } from '@/lib/os-onboard';
import { hasStore } from '@/lib/store';
import { addDaysYmd } from '@/lib/training-log';
import { createFirstPlan, withPlanBuildSlot } from '@/lib/user-plan';
import { getUser } from '@/lib/users';

export const dynamic = 'force-dynamic';

/** Makes the first plan of the signed-in user from the onboarding answers. Body: { raceName?, raceDate? }. */
async function handlePOST(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  const actor = currentActor();
  if (actor.kind !== 'user') return NextResponse.json({ error: 'Your plan is linked in the settings of the app.' }, { status: 400 });
  return withPlanBuildSlot(() => build(request, actor.userId));
}

async function build(request: Request, userId: string) {
  const body = (await request.json().catch(() => null)) as { raceName?: unknown; raceDate?: unknown } | null;
  const user = await getUser(userId);
  if (!user) return NextResponse.json({ error: 'Sign in to continue.' }, { status: 401 });

  const today = await osToday();
  const [onboard, entries] = await Promise.all([getOnboard(), loadLogEntries(addDaysYmd(today, -70), today).catch(() => [])]);
  const useAi = !!process.env.GEMINI_API_KEY && (await aiBudgetLeft());
  const result = await createFirstPlan(user, onboard, {
    raceName: typeof body?.raceName === 'string' ? body.raceName : undefined,
    raceDate: typeof body?.raceDate === 'string' && body.raceDate ? body.raceDate : undefined,
    today,
    avgWeekMiles: trainingFindings(entries, today).avgWeekMiles,
    useAi,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, planId: result.planId, ai: result.ai });
}

export const POST = osRoute(handlePOST);
