import { NextResponse } from 'next/server';
import { osRoute } from '@/lib/os-access';
import { currentActor } from '@/lib/os-actor';
import { ownerPlanId } from '@/lib/os-strava';
import { COURSE_ID_RE, RACE_REF_RE, matchRace, planRaceMiles } from '@/lib/plan-course';
import { addRace, canUseRace, listRaces, raceItem, removeRace } from '@/lib/race-list';
import { getPlan, hasStore, updatePlan } from '@/lib/store';

export const dynamic = 'force-dynamic';

/** The plan of the caller: the owner's linked plan, or the plan that belongs to the signed-in user. */
async function callerPlan() {
  const actor = currentActor();
  const planId = ownerPlanId();
  if (!planId) return null;
  const plan = await getPlan(planId);
  if (!plan) return null;
  // A user's plan id comes from the user record, and the plan must name that user as its owner.
  if (actor.kind === 'user' && plan.ownerUserId !== actor.userId) return null;
  return plan;
}

/** A browser sends a JSON body across sites only after a check that this app does not allow. */
function jsonOnly(request: Request): boolean {
  return (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

/** The race list for the caller, the race of the plan, and the race that the plan's name most likely means. */
async function handleGET() {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  const plan = await callerPlan();
  const races = await listRaces(currentActor());
  const current = plan?.raceRef ? await raceItem(currentActor(), plan.raceRef) : null;
  // The length of the plan's race keeps a 100K plan away from the 100 mile race of the same event.
  const suggestion = !current && plan ? matchRace(plan.raceName, races, planRaceMiles(plan)) : null;
  return NextResponse.json({ races, current, suggestion });
}

/**
 * Sets the race of the caller's plan.
 * { raceRef }: a race of the list. { courseId }: a course that the caller made with the course maker: it goes
 * into the list first, then the plan points to it.
 */
async function handlePOST(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  if (!jsonOnly(request)) return NextResponse.json({ error: 'Send JSON.' }, { status: 415 });
  const plan = await callerPlan();
  if (!plan) return NextResponse.json({ error: 'You have no plan yet.' }, { status: 404 });
  const actor = currentActor();
  const body = (await request.json().catch(() => null)) as { raceRef?: unknown; courseId?: unknown } | null;

  let ref = '';
  if (typeof body?.courseId === 'string' && COURSE_ID_RE.test(body.courseId)) {
    const added = await addRace(actor, body.courseId);
    if (!added) return NextResponse.json({ error: 'That course does not exist.' }, { status: 400 });
    ref = added.ref;
  } else if (typeof body?.raceRef === 'string' && RACE_REF_RE.test(body.raceRef) && (await canUseRace(actor, body.raceRef))) {
    ref = body.raceRef;
  }
  if (!ref) return NextResponse.json({ error: 'That race is not in the list.' }, { status: 400 });
  await updatePlan(plan.id, { raceRef: ref });
  // The race item goes back, so the page needs no second read.
  return NextResponse.json({ ok: true, url: `/race/${ref}`, current: await raceItem(actor, ref) });
}

/**
 * Removes the race from the caller's plan. The race stays in the list.
 * { remove: "<id>" } from the owner of the site removes an added race from the list (a wrong or junk entry).
 */
async function handleDELETE(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  if (!jsonOnly(request)) return NextResponse.json({ error: 'Send JSON.' }, { status: 415 });
  const body = (await request.json().catch(() => null)) as { remove?: unknown } | null;
  if (typeof body?.remove === 'string') {
    if (currentActor().kind !== 'owner') return NextResponse.json({ error: 'Only the owner of the site can remove a race from the list.' }, { status: 403 });
    return NextResponse.json({ ok: await removeRace(body.remove) });
  }
  const plan = await callerPlan();
  if (!plan) return NextResponse.json({ error: 'You have no plan yet.' }, { status: 404 });
  await updatePlan(plan.id, { raceRef: undefined });
  return NextResponse.json({ ok: true });
}

export const GET = osRoute(handleGET);
export const POST = osRoute(handlePOST);
export const DELETE = osRoute(handleDELETE);
