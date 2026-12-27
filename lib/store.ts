import { Redis } from '@upstash/redis';
import { createClient, type RedisClientType } from 'redis';
import type { PlanWeek } from '@/lib/plan-generator';
import type { WeeksSnapshot } from '@/lib/plan-weeks';
import type { FormChatMessage, FormReview, FormStore, RunForm } from '@/lib/form-trends';
import type { StrengthSession, StrengthWorkout } from '@/lib/strength';
import type { VideoCheck } from '@/lib/video-form';

export interface PlanRecord {
  id: string;
  /** The Athlete OS user that this plan belongs to (lib/users.ts). Only that user and the site owner can open it. Absent: an older plan, open by its link. */
  ownerUserId?: string;
  /** The race of this plan in the shared race list (lib/race-list.ts): the slug of an uploaded race, or the id of an added course. Shown at /race/<ref>. The packing list reads its aid stations. */
  raceRef?: string;
  raceUrl: string;
  raceName: string;
  raceDate: string; // YYYY-MM-DD
  weeks: number;
  firstName?: string;
  lastName?: string;
  age?: number;
  gender?: string;
  /** Race distance (e.g. "5K", "Marathon", "50K"). */
  distance?: string;
  trainingDaysPerWeek?: number;
  preferredDays?: string[];
  crossTraining?: boolean;
  crossTrainingType?: string;
  currentWeeklyMiles?: string;
  longRunDay?: string;
  injuriesOrLimitations?: string;
  preferredTimeOfDay?: string;
  trailVsRoad?: string;
  runThisDistanceBefore?: boolean;
  /** Why they're running (e.g. "First 50K", "PR / time goal"). */
  goal?: string;
  /** Target time if they have one (e.g. "under 7 hours", "6:30"). */
  targetTime?: string;
  /** Free-text extra context from the user. */
  additionalInfo?: string;
  stravaAccessToken?: string;
  stravaRefreshToken?: string;
  stravaExpiresAt?: number;
  createdAt: string;
  generatedHtml?: string;
  /** Strava training summary (last ~90 days) for display. */
  stravaSummaryText?: string;
  /** Coach overview / assessment from AI. */
  coachSummary?: string;
  /** Stored plan weeks for revision flow. */
  weeksData?: PlanWeek[];
  /** The last few versions of weeksData, saved before each revision, restore, or sync rebalance. */
  weeksDataHistory?: WeeksSnapshot[];
  /** Last time sync re-planned the current week's remaining days around logged activity. */
  weekRebalance?: { weekNum: number; at: string; signature: string; note: string; changed: boolean };
  /** Personalized tips (from AI or defaults). */
  tips?: { title: string; description: string; url?: string }[];
  /** Last Strava sync (ISO date). */
  lastSyncAt?: string;
  /** Result of comparing Strava activities to plan. */
  syncResult?: {
    completed: { weekNum: number; dayLabel: string; planned: string; actualMi: number; date: string }[];
    totalPlanned: number;
    totalCompleted: number;
    summary: string;
  };
  /** Log of all runs synced from Strava (for weekly view and adaptation). */
  runLog?: LoggedRun[];
  /** History of revision requests (what the user asked for). */
  revisionRequests?: { at: string; request: string }[];
  /** History of coach summaries so the AI can maintain context across revisions/sync. */
  coachSummaryHistory?: { at: string; summary: string }[];
  /** Coach note from progress adaptation (over/under training, recovery, encouragement). */
  adaptationNote?: string;
  /** When adaptation was last run (ISO date). */
  adaptationAt?: string;
  /** Suggested weekly adjustments from AI (e.g. reduce week 5 for recovery). */
  adaptationSuggestedWeeks?: { weekNum: number; suggestedMiles?: string; note?: string }[];
  /** Week numbers (1-based) that have already shown the goal-celebration. */
  celebratedWeekNumbers?: number[];
  /** Coach chat thread (progress & training plan Q&A). */
  coachChatHistory?: CoachChatMessage[];
  /** Strength sessions logged from /app/plan/[id]/strength: one entry per workout per day. */
  strengthLog?: StrengthSession[];
  /** Workouts built for this plan in the workout builder. The built-ins in lib/strength.ts are always available too. */
  strengthWorkouts?: StrengthWorkout[];
}

export interface CoachChatMessage {
  role: 'user' | 'assistant';
  content: string;
  at: string;
}

export interface LoggedRun {
  stravaId: number; // 0 = manually added
  date: string; // YYYY-MM-DD
  /** 1-based plan week, or 0 = synced activity before plan week 1 (baseline fitness only; not a missed workout). */
  weekNum: number;
  dayLabel: string;
  name: string;
  /** Strava sport type / type (e.g. Run, Ride). Manual entries typically omit or "Run". */
  activityType?: string;
  distanceMi: number;
  movingTimeSec?: number;
  elevationFt?: number;
  /** Perceived intensity 1–10 (optional, for manual runs). */
  perceivedIntensity?: number;
  /** Note about the run (e.g. matched planned, adaptation note). */
  note?: string;
}

const PREFIX = 'plan:';
const TTL_SEC = 60 * 60 * 24 * 365; // 1 year

/** Upstash REST API: try KV_* first, then UPSTASH_* (Vercel Marketplace). */
function getUpstashRedis(): Redis | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

let nodeRedisClient: RedisClientType | null = null;

/** Redis via REDIS_URL (e.g. Vercel Redis integration). */
async function getNodeRedis(): Promise<RedisClientType | null> {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  if (nodeRedisClient?.isOpen) return nodeRedisClient;
  const client = createClient({ url }) as RedisClientType;
  await client.connect();
  nodeRedisClient = client;
  return client;
}

export async function getPlan(id: string): Promise<PlanRecord | null> {
  const upstash = getUpstashRedis();
  if (upstash) {
    const raw = await upstash.get<PlanRecord>(PREFIX + id);
    return raw ?? null;
  }
  const client = await getNodeRedis();
  if (!client) return null;
  const raw = await client.get(PREFIX + id);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PlanRecord;
  } catch {
    return null;
  }
}

export async function setPlan(plan: PlanRecord): Promise<void> {
  const upstash = getUpstashRedis();
  if (upstash) {
    await upstash.set(PREFIX + plan.id, plan, { ex: TTL_SEC });
    return;
  }
  const client = await getNodeRedis();
  if (!client) return;
  await client.set(PREFIX + plan.id, JSON.stringify(plan), { EX: TTL_SEC });
}

export async function updatePlan(id: string, updates: Partial<PlanRecord>): Promise<void> {
  const existing = await getPlan(id);
  if (!existing) return;
  await setPlan({ ...existing, ...updates });
}

export interface PlanSummaryItem {
  id: string;
  name: string;
  raceName: string;
  raceDate: string;
  distance?: string;
  createdAt: string;
  runsLogged: number;
}

/** List all plans with summary fields (for admin dashboard). */
export async function listAllPlansSummary(): Promise<PlanSummaryItem[]> {
  const upstash = getUpstashRedis();
  let keys: string[] = [];
  if (upstash) {
    keys = (await upstash.keys(PREFIX + '*')) as string[];
  } else {
    const client = await getNodeRedis();
    if (!client) return [];
    keys = await client.keys(PREFIX + '*');
  }
  const ids = keys.map((k) => k.startsWith(PREFIX) ? k.slice(PREFIX.length) : k).filter(Boolean);
  const summaries: PlanSummaryItem[] = [];
  for (const id of ids) {
    const plan = await getPlan(id);
    if (!plan) continue;
    const name = [plan.firstName, plan.lastName].filter(Boolean).join(' ').trim() || '—';
    summaries.push({
      id: plan.id,
      name,
      raceName: plan.raceName,
      raceDate: plan.raceDate,
      distance: plan.distance,
      createdAt: plan.createdAt,
      runsLogged: plan.runLog?.length ?? 0,
    });
  }
  summaries.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return summaries;
}

const FORM_KEY = 'form:data';
/** Kept apart from form:data, so a chat reply can't overwrite runs a refresh is saving. */
const FORM_CHAT_KEY = 'form:chat';

export async function getJson<T>(key: string): Promise<T | null> {
  const upstash = getUpstashRedis();
  if (upstash) return upstash.get<T>(key);
  const client = await getNodeRedis();
  const raw = await client?.get(key);
  return raw ? (JSON.parse(raw) as T) : null;
}

export async function setJson(key: string, value: unknown, ttlSec = TTL_SEC): Promise<void> {
  const upstash = getUpstashRedis();
  if (upstash) {
    await upstash.set(key, value, { ex: ttlSec });
    return;
  }
  const client = await getNodeRedis();
  await client?.set(key, JSON.stringify(value), { EX: ttlSec });
}

export async function deleteKeys(...keys: string[]): Promise<void> {
  const upstash = getUpstashRedis();
  if (upstash) {
    await upstash.del(...keys);
    return;
  }
  const client = await getNodeRedis();
  await client?.del(keys);
}

export async function getFormStore(): Promise<FormStore> {
  return (await getJson<FormStore>(FORM_KEY)) ?? { runs: [], pending: [] };
}

export function setFormStore(data: FormStore): Promise<void> {
  return setJson(FORM_KEY, data);
}

export async function getFormChat(): Promise<FormChatMessage[]> {
  return (await getJson<FormChatMessage[]>(FORM_CHAT_KEY)) ?? [];
}

export function setFormChat(messages: FormChatMessage[]): Promise<void> {
  return setJson(FORM_CHAT_KEY, messages);
}

/** A Garmin Connect Developer Program link. Tokens are sealed with lib/garmin-oauth.ts before they are stored. */
export interface GarminLink {
  userId: string;
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. */
  accessExpiresAt: number;
  refreshExpiresAt: number;
  connectedAt: string;
}

/**
 * Running form for one athlete, kept without an account: anyone with the record's link can open it.
 * Runs come from uploaded FIT files or from a linked Garmin account.
 */
export interface FormRecord {
  id: string;
  createdAt: string;
  runs: RunForm[];
  /** Video form checks, newest first. */
  videoChecks?: VideoCheck[];
  review?: FormReview;
  updatedAt?: string;
  garmin?: GarminLink;
}

const FORM_RECORD_PREFIX = 'formrec:';
/** Kept apart from the record, so a chat reply can't overwrite runs an upload is saving. */
const FORM_RECORD_CHAT_PREFIX = 'formrecchat:';
const GARMIN_USER_PREFIX = 'garminuser:';
const GARMIN_AUTH_PREFIX = 'garminauth:';
const GARMIN_AUTH_TTL_SEC = 15 * 60;
export const FORM_RECORD_ID_RE = /^[a-f0-9]{12}$/;

export async function getFormRecord(id: string): Promise<FormRecord | null> {
  if (!FORM_RECORD_ID_RE.test(id)) return null;
  return getJson<FormRecord>(FORM_RECORD_PREFIX + id);
}

export function setFormRecord(record: FormRecord): Promise<void> {
  return setJson(FORM_RECORD_PREFIX + record.id, record);
}

export async function getFormRecordChat(id: string): Promise<FormChatMessage[]> {
  if (!FORM_RECORD_ID_RE.test(id)) return [];
  return (await getJson<FormChatMessage[]>(FORM_RECORD_CHAT_PREFIX + id)) ?? [];
}

export function setFormRecordChat(id: string, messages: FormChatMessage[]): Promise<void> {
  return setJson(FORM_RECORD_CHAT_PREFIX + id, messages);
}

/** Removes the record, its chat and its Garmin user mapping. */
export async function deleteFormRecord(record: FormRecord): Promise<void> {
  const keys = [FORM_RECORD_PREFIX + record.id, FORM_RECORD_CHAT_PREFIX + record.id];
  if (record.garmin) keys.push(GARMIN_USER_PREFIX + record.garmin.userId);
  await deleteKeys(...keys);
}

/** Which form record a Garmin user's activity files go to. */
export async function getGarminUserRecord(userId: string): Promise<string | null> {
  return getJson<string>(GARMIN_USER_PREFIX + userId);
}

export function setGarminUserRecord(userId: string, recordId: string): Promise<void> {
  return setJson(GARMIN_USER_PREFIX + userId, recordId);
}

export function deleteGarminUserRecord(userId: string): Promise<void> {
  return deleteKeys(GARMIN_USER_PREFIX + userId);
}

/** The PKCE verifier and record for one Garmin sign-in, kept for 15 minutes under its state value. */
export type GarminAuthState = { recordId: string; verifier: string };

export function setGarminAuthState(state: string, value: GarminAuthState): Promise<void> {
  return setJson(GARMIN_AUTH_PREFIX + state, value, GARMIN_AUTH_TTL_SEC);
}

/** Reads and removes the state, so a sign-in callback can be used only once. */
export async function takeGarminAuthState(state: string): Promise<GarminAuthState | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(state)) return null;
  const value = await getJson<GarminAuthState>(GARMIN_AUTH_PREFIX + state);
  if (value) await deleteKeys(GARMIN_AUTH_PREFIX + state);
  return value;
}

/**
 * Strength workouts and sessions kept without a running plan. Like a plan, a
 * record has no account: anyone with its link can open it.
 */
export interface StrengthRecord {
  id: string;
  createdAt: string;
  /** Same shape and meaning as PlanRecord.strengthLog. */
  strengthLog?: StrengthSession[];
  /** Same shape and meaning as PlanRecord.strengthWorkouts. */
  strengthWorkouts?: StrengthWorkout[];
}

const STRENGTH_PREFIX = 'strength:';
const STRENGTH_ID_RE = /^[a-f0-9]{12}$/;

export async function getStrengthRecord(id: string): Promise<StrengthRecord | null> {
  if (!STRENGTH_ID_RE.test(id)) return null;
  return getJson<StrengthRecord>(STRENGTH_PREFIX + id);
}

export function setStrengthRecord(record: StrengthRecord): Promise<void> {
  return setJson(STRENGTH_PREFIX + record.id, record);
}

export async function updateStrengthRecord(id: string, updates: Partial<StrengthRecord>): Promise<void> {
  const existing = await getStrengthRecord(id);
  if (!existing) return;
  await setStrengthRecord({ ...existing, ...updates });
}

const COURSE_PREFIX = 'course:';

/** True when Redis is configured. Without it, nothing can be saved. */
export function hasStore(): boolean {
  return !!(getUpstashRedis() || process.env.REDIS_URL);
}

/** A 3D course page that a visitor made. The data has the format in public/course/README.md. */
export function getCourse(id: string): Promise<Record<string, unknown> | null> {
  return getJson<Record<string, unknown>>(COURSE_PREFIX + id);
}

/** ttlSec: a course of the shared race list lives as long as its list entry. */
export function setCourse(id: string, data: unknown, ttlSec?: number): Promise<void> {
  return ttlSec ? setJson(COURSE_PREFIX + id, data, ttlSec) : setJson(COURSE_PREFIX + id, data);
}

/** Count an event under a key that expires ttlSec after the first event. */
export async function countAttempt(key: string, ttlSec: number): Promise<number> {
  const upstash = getUpstashRedis();
  if (upstash) {
    const count = await upstash.incr(key);
    if (count === 1) await upstash.expire(key, ttlSec);
    return count;
  }
  const client = await getNodeRedis();
  if (!client) return 0;
  const count = await client.incr(key);
  if (count === 1) await client.expire(key, ttlSec);
  return count;
}
