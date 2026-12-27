import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Who a Fitness OS request is for.
 *
 * The OS started as an owner singleton: fixed Redis keys and values from env. With accounts, each read and write on
 * the OS path is for one actor. The actor lives in an AsyncLocalStorage context for the length of the request, so the
 * data functions do not all need a new parameter.
 *
 * The rules of this file are the wall between the owner's data and each user's data:
 * - There is no default actor. Code that builds an OS key or reads an owner setting with no actor throws.
 * - The owner keeps the old key names ('os:chat'). A user gets 'u:<userId>:os:chat'.
 * - A value from env (the owner's Strava token, Garmin key, gym token, plan id, time zone) is for the owner only.
 */
export type OsActor =
  | { kind: 'owner' }
  | {
      kind: 'user';
      userId: string;
      /** The plan of the user, when they have one. */
      planId?: string;
      /** IANA zone of the user. */
      timeZone?: string;
      /** The user's own Garmin Connect personal API key, sealed (lib/garmin-oauth.ts sealToken). Absent: no watch connection. */
      garminKey?: string;
    };

const context = new AsyncLocalStorage<OsActor>();

/** User ids are made by this app (lib/users.ts): 24 hex characters. A key is never built from another shape. */
export const USER_ID_RE = /^[a-f0-9]{24}$/;

/** Runs fn with the actor set. Every OS route and page calls this one time, after it has checked who the caller is. */
export function runAsActor<T>(actor: OsActor, fn: () => Promise<T>): Promise<T> {
  if (actor.kind === 'user' && !USER_ID_RE.test(actor.userId)) throw new Error('Invalid user id');
  return context.run(actor, fn);
}

/** The actor of this request, or undefined when the code runs outside the Fitness OS (the running form tool). */
export function maybeActor(): OsActor | undefined {
  return context.getStore();
}

/** The actor of this request. Throws when none is set: a missing actor is a bug, and it must not read the owner's data. */
export function currentActor(): OsActor {
  const actor = context.getStore();
  if (!actor) throw new Error('No Fitness OS actor is set for this request');
  return actor;
}

export function isOwnerActor(): boolean {
  return currentActor().kind === 'owner';
}

/** The Redis key (or counter name) of the current actor for an owner key name. */
export function osKey(base: string): string {
  const actor = currentActor();
  return actor.kind === 'owner' ? base : `u:${actor.userId}:${base}`;
}

/** An env value that belongs to the owner. '' for every other actor, so a user never gets the owner's setting. */
export function ownerEnv(name: string): string {
  return isOwnerActor() ? (process.env[name]?.trim() ?? '') : '';
}
