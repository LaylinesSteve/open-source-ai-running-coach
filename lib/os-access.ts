import 'server-only';
import { NextResponse } from 'next/server';
import { hasAccess } from '@/lib/auth';
import { isOwnerActor, osKey, runAsActor, type OsActor } from '@/lib/os-actor';
import { countAttempt } from '@/lib/store';
import { actorOf, getSessionUser, getUserGarminKey, signupOpen, type UserRecord } from '@/lib/users';

/** Who the caller of an OS request is: the owner (the passkey cookie), a signed-in user, or nobody. */
export async function resolveOsActor(): Promise<{ actor: OsActor; user?: UserRecord } | null> {
  // The passkey comes first: the owner keeps the owner's data when both cookies are in the browser.
  if (await hasAccess()) return { actor: { kind: 'owner' } };
  // OS_SIGNUP is the switch for accounts as a whole: with it off, a session cookie opens nothing.
  const user = signupOpen() ? await getSessionUser() : null;
  if (!user) return null;
  // A failed read of the watch key gives a user with no watch for this request, not a failed page.
  const garminKey = await getUserGarminKey(user.id).catch(() => undefined);
  return { actor: actorOf(user, garminKey), user };
}

/**
 * A budget of AI calls for one user account: 20 each hour. The owner has no budget here.
 * Returns true when the caller can make one more call. The count is by account, so two users at one address do not share it.
 */
export async function aiBudgetLeft(): Promise<boolean> {
  if (isOwnerActor()) return true;
  return (await countAttempt(osKey('os-ai'), 3600)) <= 20;
}

/**
 * Wraps a route handler of /api/os. The handler runs only for a known caller, and inside that caller's actor context,
 * so each key and each owner setting it touches is the caller's own.
 * ownerOnly: the route uses the owner's gym or watch connection, which a user does not have.
 */
export function osRoute<A extends unknown[]>(
  handler: (...args: A) => Promise<Response>,
  options: { ownerOnly?: boolean } = {}
): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    const who = await resolveOsActor();
    if (!who) return NextResponse.json({ error: 'Sign in to continue.' }, { status: 401 });
    if (options.ownerOnly && who.actor.kind !== 'owner') {
      return NextResponse.json({ error: 'This part is not available for your account yet.' }, { status: 403 });
    }
    return runAsActor(who.actor, () => handler(...args));
  };
}
