/** Types and lists of the Athlete OS onboarding. No logic that needs the server, so the client can import it. */
import type { Finding } from '@/lib/findings';

export const GOAL_TYPES = ['race', 'fit', 'steady'] as const;
export const ONBOARD_DISTANCES = ['5K', '10K', 'Half', 'Marathon', 'Ultra'] as const;
export const GYM_MODES = ['no', 'days', 'online'] as const;

export interface OnboardGoal {
  type: (typeof GOAL_TYPES)[number];
  distance?: (typeof ONBOARD_DISTANCES)[number];
  /** The length of an ultra in miles, typed by the user. */
  ultraMiles?: number;
}

export interface OnboardGym {
  mode: (typeof GYM_MODES)[number];
  /** 0 Monday to 6 Sunday. Only with mode 'days'. */
  days: number[];
}

export interface OnboardState {
  goal?: OnboardGoal;
  gym?: OnboardGym;
  /** The run goal of one week, for a user with no plan. weekStart is the Monday. */
  weekGoal?: { weekStart: string; miles: number };
  /** Set when the user ends the onboarding. */
  doneAt?: string;
}

/** GET /api/os/onboard */
export interface OnboardView {
  firstName?: string;
  today: string;
  state: OnboardState;
  findings: Finding[];
  runs: number;
  avgWeekMiles: number;
  /** The best recent effort, for the race estimate on the goal step. */
  effort?: { miles: number; seconds: number };
  /** Strava gave no activities, with the reason when there is one. */
  stravaError?: string;
}
