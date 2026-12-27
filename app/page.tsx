import type { Metadata } from 'next';
import { connection } from 'next/server';
import HomePage from '@/app/components/HomePage';
import { signupOpen } from '@/lib/users';

export const metadata: Metadata = {
  title: 'Athlete OS | Train for your first ultramarathon',
  description:
    'Free, open source training for new ultra runners. Athlete OS turns your Strava runs into one clear page each day, with ultra plans, 3D race courses and packing lists.',
  keywords: [
    'first ultramarathon',
    'ultra running for beginners',
    'ultramarathon training plan',
    '50K training plan',
    '50 mile training plan',
    'trail running',
    'Strava',
    'free running coach',
    'open source',
  ],
  openGraph: {
    title: 'Athlete OS | Train for your first ultramarathon',
    description:
      'Your Strava runs, turned into one clear page each day. Free, open source training for new ultra runners.',
    url: '/',
    siteName: 'Open Running Coach',
    images: [{ url: '/meta-image.png', width: 1200, height: 630, alt: 'Open Running Coach' }],
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Athlete OS | Train for your first ultramarathon',
    description:
      'Your Strava runs, turned into one clear page each day. Free, open source training for new ultra runners.',
    images: ['/meta-image.png'],
  },
};

export default async function Page() {
  // OS_SIGNUP is read for each request, not at build time.
  await connection();
  return <HomePage signupOpen={signupOpen()} />;
}
