import 'server-only';
import { osKey } from '@/lib/os-actor';
import { getJson, setJson } from '@/lib/store';
import type { OnboardGoal, OnboardGym, OnboardState } from '@/lib/onboard-types';
import { GOAL_TYPES, GYM_MODES, ONBOARD_DISTANCES } from '@/lib/onboard-types';

/** The onboarding answers of the current actor. One key for each actor (osKey). */
const KEY = 'os:onboard';
const TTL_SEC = 5 * 365 * 24 * 60 * 60;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanGoal(v: unknown): OnboardGoal | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const g = v as Record<string, unknown>;
  const type = GOAL_TYPES.find((t) => t === g.type);
  if (!type) return undefined;
  const goal: OnboardGoal = { type };
  if (type === 'race') {
    const distance = ONBOARD_DISTANCES.find((d) => d === g.distance);
    if (distance) goal.distance = distance;
    const miles = Number(g.ultraMiles);
    if (distance === 'Ultra' && Number.isFinite(miles) && miles > 26.2 && miles <= 250) goal.ultraMiles = Math.round(miles * 10) / 10;
  }
  return goal;
}

function cleanGym(v: unknown): OnboardGym | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const g = v as Record<string, unknown>;
  const mode = GYM_MODES.find((m) => m === g.mode);
  if (!mode) return undefined;
  const days = Array.isArray(g.days) ? [...new Set(g.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
  return { mode, days: mode === 'days' ? days : [] };
}

function clean(v: unknown): OnboardState {
  const s = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out: OnboardState = {};
  const goal = cleanGoal(s.goal);
  if (goal) out.goal = goal;
  const gym = cleanGym(s.gym);
  if (gym) out.gym = gym;
  const wg = s.weekGoal as Record<string, unknown> | undefined;
  const miles = Number(wg?.miles);
  if (wg && typeof wg.weekStart === 'string' && YMD_RE.test(wg.weekStart) && Number.isFinite(miles) && miles >= 1 && miles <= 200) {
    out.weekGoal = { weekStart: wg.weekStart, miles: Math.round(miles) };
  }
  if (typeof s.doneAt === 'string' && !Number.isNaN(Date.parse(s.doneAt))) out.doneAt = s.doneAt;
  return out;
}

export async function getOnboard(): Promise<OnboardState> {
  return clean(await getJson<unknown>(osKey(KEY)));
}

/** Saves the answers that the patch holds. Only known fields with valid values are stored. */
export async function saveOnboard(patch: unknown, done: boolean, weekStart: string): Promise<OnboardState> {
  // The week of a goal is the server's current week (the Monday that the Today page compares with), never a date from the request.
  const input = patch && typeof patch === 'object' ? (patch as Record<string, unknown>) : {};
  const wg = input.weekGoal && typeof input.weekGoal === 'object' ? { ...(input.weekGoal as object), weekStart } : undefined;
  const fresh = clean({ ...input, weekGoal: wg });
  // The end time is set here, never from the request.
  delete fresh.doneAt;
  const next: OnboardState = { ...(await getOnboard()), ...fresh };
  if (done && !next.doneAt) next.doneAt = new Date().toISOString();
  await setJson(osKey(KEY), next, TTL_SEC);
  return next;
}
