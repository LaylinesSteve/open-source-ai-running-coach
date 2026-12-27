import type { Metadata } from 'next';
import RACES from '@/public/course/races/index.json';
import { canAccessPlan } from '@/lib/auth';
import type { PackingPreset, RaceFacts } from '@/lib/packing';
import { RACE_REF_RE, planRaceMiles } from '@/lib/plan-course';
import { raceFactsOf } from '@/lib/race-list';
import { getPlan } from '@/lib/store';
import PackingClient from './PackingClient';

export const metadata: Metadata = {
  title: 'Ultra packing list',
  description:
    'Build the packing list for your ultramarathon. It reads the aid station gaps, drop bags, night hours and expected weather of your race, starts from a stock list, and an AI chat fits it to you. Download it as a spreadsheet.',
};

/**
 * The race of a plan, for a visitor who can open that plan (?plan=<id> from the Athlete OS): the name, the date and
 * the length, and the aid stations when the plan has a race of the race list. null for no plan, or a plan the visitor cannot open.
 */
async function planPreset(planId: string | undefined): Promise<PackingPreset | null> {
  if (!planId || !/^[A-Za-z0-9_-]{4,40}$/.test(planId)) return null;
  try {
    if (!(await canAccessPlan(planId))) return null;
    const plan = await getPlan(planId);
    if (!plan) return null;
    // The race of the plan in the shared list: an uploaded race of the site, or a race that a person added.
    const course = plan.raceRef && RACE_REF_RE.test(plan.raceRef) ? await raceFactsOf(plan.raceRef) : null;
    return {
      planId,
      raceName: String(plan.raceName ?? '').slice(0, 120),
      date: /^\d{4}-\d{2}-\d{2}$/.test(plan.raceDate ?? '') ? plan.raceDate : '',
      ...(planRaceMiles(plan) ? { distanceMi: planRaceMiles(plan) } : {}),
      ...(course ? { race: course } : {}),
    };
  } catch {
    return null;
  }
}

export default async function PackingPage({ searchParams }: { searchParams: Promise<{ plan?: string | string[] }> }) {
  const { plan } = await searchParams;
  const [list, preset] = await Promise.all([
    Promise.all(RACES.map((race) => raceFactsOf(race.slug))),
    planPreset(Array.isArray(plan) ? plan[0] : plan),
  ]);
  const races = list.filter((race) => race !== null);
  // An added race of the plan is one more race in the list. An uploaded race is in the list already.
  if (preset?.race && !races.some((r) => r.slug === preset.race?.slug)) races.unshift(preset.race);
  return <PackingClient races={races} preset={preset ?? undefined} />;
}
