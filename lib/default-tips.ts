import type { PlanTip } from '@/lib/ai-plan';

// No URLs here: PlanTips adds a checked link from lib/tip-links.ts by topic.

const MARATHON_TIPS: PlanTip[] = [
  { title: 'Long run pace', description: 'Keep long runs easy—conversational pace. Save effort for race day.' },
  { title: 'Race week', description: 'Short, easy runs only Tue/Thu; rest or walk Friday; race Saturday.' },
  { title: 'Fueling', description: 'Practice race-day nutrition and hydration on 16–20 mi long runs.' },
  { title: 'Recovery', description: 'Sleep and easy days matter as much as the hard efforts. Don’t skip rest.' },
];

const ULTRA_TIPS: PlanTip[] = [
  { title: 'Trail time', description: 'Get on trail for every long run and at least one other run per week.' },
  { title: 'Walk when you need to', description: 'Power-hiking steep sections is part of ultra racing. Practice it.' },
  { title: 'Back-to-backs', description: 'Optional: long run Saturday, 3–4 mi easy Sunday to simulate tired legs.' },
  { title: 'Fueling', description: 'Practice race-day nutrition and hydration on 14–18+ mi long runs.' },
];

const SHORT_RACE_TIPS: PlanTip[] = [
  { title: 'Consistency', description: 'Three to four runs per week beats sporadic big weeks.' },
  { title: 'Speed work', description: 'Include one workout (intervals or tempo) per week once base is set.' },
  { title: 'Race week', description: 'Taper with a few short, easy runs. Rest the day before.' },
];

/** Default tips when AI doesn't return any or for non-AI plans. */
export function getDefaultTips(distance: string): PlanTip[] {
  const d = distance?.toLowerCase() ?? '';
  if (d.includes('50') && (d.includes('mile') || d.includes('k')) || d.includes('100')) return ULTRA_TIPS;
  if (d.includes('5k') || d.includes('10k') || d.includes('half')) return SHORT_RACE_TIPS;
  return MARATHON_TIPS;
}
