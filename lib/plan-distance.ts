import type { OnboardState } from '@/lib/onboard-types';

/** The plan builder knows these distance names only. An ultra of another length takes the nearest one. */
export function planDistance(goal: OnboardState['goal']): string | null {
  if (goal?.type !== 'race' || !goal.distance) return null;
  if (goal.distance === 'Half') return 'Half Marathon';
  if (goal.distance !== 'Ultra') return goal.distance;
  const miles = goal.ultraMiles ?? 31;
  return miles <= 40 ? '50K' : miles <= 56 ? '50 Mile' : miles <= 80 ? '100K' : '100 Mile';
}

