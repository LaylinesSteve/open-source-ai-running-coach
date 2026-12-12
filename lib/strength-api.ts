import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { countAttempt } from '@/lib/store';
import type { StrengthSession, StrengthWorkout } from '@/lib/strength';
import { WORKOUT_LIMITS, findWorkout, isBuiltInWorkout, sanitizeSession, sanitizeWorkout } from '@/lib/strength';
import type { AthleteContext } from '@/lib/strength-ai';
import { generateStrengthWorkout } from '@/lib/strength-ai';

/**
 * The work behind the strength routes. A running plan and a standalone strength
 * record hold the same two fields, so both sets of routes call these after they
 * load their record and check access.
 */
export interface StrengthHolder {
  strengthLog?: StrengthSession[];
  strengthWorkouts?: StrengthWorkout[];
}

/** Writes the changed fields back to the record the route loaded. */
type Save = (updates: StrengthHolder) => Promise<void>;

/** Sessions kept per record. Two a week for a 24-week build is under 50. */
const MAX_SESSIONS = 200;

/** Each draft is a paid model call and records open by link, so drafts are capped per record. */
const MAX_DRAFTS = 20;
const DRAFT_WINDOW_SEC = 60 * 60;

/** Save one strength session. One entry per workout per day, so a later save for the same day replaces it. */
export async function saveStrengthSession(request: NextRequest, holder: StrengthHolder, save: Save): Promise<NextResponse> {
  let body: { workoutId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const workout = typeof body?.workoutId === 'string' ? findWorkout(holder.strengthWorkouts, body.workoutId) : null;
  if (!workout) {
    return NextResponse.json({ error: 'Unknown workout' }, { status: 400 });
  }
  const session = sanitizeSession(workout, body);
  if (!session) {
    return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 });
  }
  session.updatedAt = session.updatedAt ?? new Date().toISOString();

  const others = (holder.strengthLog ?? []).filter(
    (s) => !(s.workoutId === session.workoutId && s.date === session.date)
  );
  const strengthLog = [...others, session]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_SESSIONS);
  await save({ strengthLog });

  return NextResponse.json({ ok: true, updatedAt: session.updatedAt });
}

/**
 * Save a workout built in the workout builder. A body whose id matches one of
 * this record's workouts replaces it; anything else (no id, or a built-in's id)
 * is stored as a new workout, so built-ins are copied rather than changed.
 */
export async function saveStrengthWorkout(request: NextRequest, holder: StrengthHolder, save: Save): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const workout = sanitizeWorkout(body);
  if (!workout) {
    return NextResponse.json({ error: 'A workout needs a title and at least one named exercise.' }, { status: 400 });
  }

  const existing = holder.strengthWorkouts ?? [];
  const replaces = workout.id !== '' && existing.some((w) => w.id === workout.id);
  if (!replaces) {
    if (existing.length >= WORKOUT_LIMITS.workoutsPerPlan) {
      return NextResponse.json(
        { error: `You can keep ${WORKOUT_LIMITS.workoutsPerPlan} workouts. Delete one to add another.` },
        { status: 400 }
      );
    }
    do {
      workout.id = `w-${randomUUID().slice(0, 8)}`;
    } while (isBuiltInWorkout(workout.id) || existing.some((w) => w.id === workout.id));
  }
  const strengthWorkouts = replaces ? existing.map((w) => (w.id === workout.id ? workout : w)) : [...existing, workout];
  await save({ strengthWorkouts });

  return NextResponse.json({ ok: true, workout });
}

/** Remove one of this record's workouts. Body: { id }. Sessions already logged against it stay in strengthLog. */
export async function deleteStrengthWorkout(request: NextRequest, holder: StrengthHolder, save: Save): Promise<NextResponse> {
  const body: { id?: unknown } = await request.json().catch(() => ({}));
  const existing = holder.strengthWorkouts ?? [];
  if (typeof body.id !== 'string' || !existing.some((w) => w.id === body.id)) {
    return NextResponse.json({ error: 'No workout with that id here' }, { status: 404 });
  }
  await save({ strengthWorkouts: existing.filter((w) => w.id !== body.id) });

  return NextResponse.json({ ok: true, removed: true });
}

/**
 * Draft a workout from a plain-language request. Nothing is saved: the builder
 * shows the draft for review. draftKey names the record for the draft cap.
 */
export async function draftStrengthWorkout(
  request: NextRequest,
  athlete: AthleteContext,
  draftKey: string
): Promise<NextResponse> {
  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: 'The coach is not configured (missing GEMINI_API_KEY)' }, { status: 503 });
  }

  let body: { request?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const text = typeof body.request === 'string' ? body.request.trim() : '';
  if (!text) {
    return NextResponse.json({ error: 'Describe the workout you want.' }, { status: 400 });
  }
  if (text.length > 1500) {
    return NextResponse.json({ error: 'That description is too long. Keep it under 1,500 characters.' }, { status: 400 });
  }

  const drafts = await countAttempt(`strength-drafts:${draftKey}`, DRAFT_WINDOW_SEC);
  if (drafts > MAX_DRAFTS) {
    return NextResponse.json({ error: 'Too many drafts in the last hour. Try again later, or build it by hand below.' }, { status: 429 });
  }

  try {
    const workout = await generateStrengthWorkout(athlete, text);
    return NextResponse.json({ ok: true, workout });
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : 'The coach could not draft a workout';
    return NextResponse.json({ error: errMsg }, { status: 500 });
  }
}
