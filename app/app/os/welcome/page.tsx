import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { resolveOsActor } from '@/lib/os-access';
import { signupOpen } from '@/lib/users';
import WelcomeClient from './WelcomeClient';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Athlete OS', robots: { index: false } };

const ERRORS: Record<string, string> = {
  denied: 'Strava did not connect. Try again when you are ready.',
  state: 'That sign-in link is too old. Start again.',
  scope: 'The app needs to read your activities. Connect again and keep the activity box ticked.',
  failed: 'Strava did not answer. Try again in a minute.',
};

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  if (await resolveOsActor()) redirect('/app/os');
  if (!signupOpen()) notFound();
  const { error } = await searchParams;
  const key = Array.isArray(error) ? error[0] : error;
  return <WelcomeClient error={typeof key === 'string' && Object.hasOwn(ERRORS, key) ? ERRORS[key] : undefined} />;
}
