import type { OnboardState } from '@/lib/onboard-types';

/** The length of an ultra in miles, or null when the value is not a length that the app accepts. */
export function ultraLength(value: unknown): number | null {
  const miles = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim().replace(',', '.') || NaN) : NaN;
  // Rounded first: a value that this function returns must pass the same check again.
  const rounded = Math.round(miles * 10) / 10;
  return rounded > 26.2 && rounded <= 250 ? rounded : null;
}

/** The plan builder knows these distance names only. An ultra of another length takes the nearest one. */
export function planDistance(goal: OnboardState['goal']): string | null {
  if (goal?.type !== 'race' || !goal.distance) return null;
  if (goal.distance === 'Half') return 'Half Marathon';
  if (goal.distance !== 'Ultra') return goal.distance;
  const miles = goal.ultraMiles ?? 31;
  return miles <= 40 ? '50K' : miles <= 56 ? '50 Mile' : miles <= 80 ? '100K' : '100 Mile';
}

