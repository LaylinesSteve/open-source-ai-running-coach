import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { resolveOsActor } from '@/lib/os-access';
import { runAsActor } from '@/lib/os-actor';
import { getOnboard } from '@/lib/os-onboard';
import { signupOpen } from '@/lib/users';
import StartClient from './StartClient';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Set up | Athlete OS', robots: { index: false } };

/** The setup of a new user: the findings first, then four short questions. The owner has no setup. */
export default async function StartPage() {
  const who = await resolveOsActor();
  if (!who) redirect(signupOpen() ? '/app/os/welcome' : '/app/unlock?next=' + encodeURIComponent('/app/os'));
  if (who.actor.kind !== 'user') redirect('/app/os');
  // The setup runs one time.
  if ((await runAsActor(who.actor, () => getOnboard())).doneAt) redirect('/app/os');
  return <StartClient firstName={who.user?.firstName} />;
}
