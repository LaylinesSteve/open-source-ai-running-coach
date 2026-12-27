import { NextResponse } from 'next/server';
import { osRoute } from '@/lib/os-access';
import { currentActor } from '@/lib/os-actor';
import type { OsPlanProfile } from '@/lib/os-types';
import { DAYS, PLAN_TEXT_LIMITS, RACE_LINK_ERROR, SURFACES, TIMES_OF_DAY, raceLinkOk } from '@/lib/plan-setup';
import { getPlan, hasStore, updatePlan, type PlanRecord } from '@/lib/store';

export const dynamic = 'force-dynamic';

const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => list.find((item) => item === v);

/**
 * Saves details of the signed-in user's plan ("Tune your plan"). Body: { profile }.
 * Only known fields with valid values are stored. The answer holds a request text for the coach when a saved
 * detail changes the training; the page shows the coach's change as a preview before the plan changes.
 */
async function handlePOST(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  const actor = currentActor();
  if (actor.kind !== 'user' || !actor.planId) return NextResponse.json({ error: 'You have no plan yet.' }, { status: 400 });
  const plan = await getPlan(actor.planId);
  if (!plan || plan.ownerUserId !== actor.userId) return NextResponse.json({ error: 'You have no plan yet.' }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { profile?: Record<string, unknown> } | null;
  const p = body?.profile && typeof body.profile === 'object' ? body.profile : null;
  if (!p) return NextResponse.json({ error: 'Send the details as JSON.' }, { status: 400 });

  const updates: Partial<PlanRecord> = {};
  const asks: string[] = [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  /** Stores a field only when its value differs from the plan. `ask` is the sentence for the coach, for a change that the training depends on. */
  const put = <K extends keyof PlanRecord>(key: K, value: PlanRecord[K] | undefined, ask?: string) => {
    if (same(plan[key], value)) return;
    updates[key] = value;
    if (ask && value !== undefined) asks.push(ask);
  };
  const cleared = (v: unknown) => v === '' || v === null;

  if ('raceName' in p) {
    const v = text(p.raceName, PLAN_TEXT_LIMITS.raceName);
    // A plan always has a race name: an empty value keeps the old one.
    if (v) put('raceName', v);
  }
  if ('raceUrl' in p) {
    const v = text(p.raceUrl, PLAN_TEXT_LIMITS.raceUrl) ?? '';
    if (!raceLinkOk(v)) return NextResponse.json({ error: RACE_LINK_ERROR }, { status: 400 });
    put('raceUrl', v);
  }
  if ('targetTime' in p) {
    const v = text(p.targetTime, PLAN_TEXT_LIMITS.targetTime) || undefined;
    put('targetTime', v, `My target time is ${v}.`);
  }
  if ('trainingDaysPerWeek' in p) {
    const n = Number(p.trainingDaysPerWeek);
    if (cleared(p.trainingDaysPerWeek)) put('trainingDaysPerWeek', undefined);
    else if (Number.isInteger(n) && n >= 2 && n <= 7) put('trainingDaysPerWeek', n, `I can run ${n} days a week.`);
    else return NextResponse.json({ error: 'Run days a week must be 2 to 7.' }, { status: 400 });
  }
  if ('preferredDays' in p && Array.isArray(p.preferredDays)) {
    const days = DAYS.filter((d) => (p.preferredDays as unknown[]).includes(d));
    put('preferredDays', days.length ? [...days] : undefined, `My run days are ${days.join(', ')}.`);
  }
  if ('longRunDay' in p) {
    const v = oneOf(p.longRunDay, DAYS);
    if (v || cleared(p.longRunDay)) put('longRunDay', v, `My long run day is ${v}.`);
  }
  if ('preferredTimeOfDay' in p) {
    const v = oneOf(p.preferredTimeOfDay, TIMES_OF_DAY);
    if (v || cleared(p.preferredTimeOfDay)) put('preferredTimeOfDay', v);
  }
  if ('trailVsRoad' in p) {
    const v = oneOf(p.trailVsRoad, SURFACES);
    if (v || cleared(p.trailVsRoad)) put('trailVsRoad', v, v && v !== 'No preference' ? `I train on: ${v.toLowerCase()}.` : undefined);
  }
  if ('injuriesOrLimitations' in p) {
    const v = text(p.injuriesOrLimitations, PLAN_TEXT_LIMITS.injuriesOrLimitations) || undefined;
    put('injuriesOrLimitations', v, `Injuries or limits: ${v}`);
  }
  if ('age' in p) {
    const n = Number(p.age);
    if (cleared(p.age)) put('age', undefined);
    else if (Number.isInteger(n) && n >= 10 && n <= 100) put('age', n);
    else return NextResponse.json({ error: 'Enter an age from 10 to 100.' }, { status: 400 });
  }
  if ('additionalInfo' in p) {
    const v = text(p.additionalInfo, PLAN_TEXT_LIMITS.additionalInfo) || undefined;
    put('additionalInfo', v, `Also: ${v}`);
  }
  // Nothing differs from the plan: that is a good answer, with no request for the coach.
  if (Object.keys(updates).length === 0) return NextResponse.json({ ok: true, saved: [], request: '' });

  await updatePlan(plan.id, updates);
  const saved = Object.keys(updates) as (keyof OsPlanProfile)[];
  return NextResponse.json({
    ok: true,
    saved,
    request: asks.length ? `Update my plan for these details, and change only what they need. ${asks.join(' ')}` : '',
  });
}

export const POST = osRoute(handlePOST);
