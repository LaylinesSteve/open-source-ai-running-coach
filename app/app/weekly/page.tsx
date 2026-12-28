import { Suspense } from 'react';
import type { Metadata } from 'next';
import HubBar from '@/app/components/HubBar';
import WeeklyPageClient from './WeeklyPageClient';

export const metadata: Metadata = {
  title: 'Weekly Strava Summary',
  description: 'Connect Strava and see your weekly mileage, pace, and elevation recap.',
};

export default function WeeklyPage() {
  return (
    <>
      <HubBar tab="today" width={420} />
    <Suspense
      fallback={
        <p
          style={{
            margin: 0,
            padding: '80px 24px',
            textAlign: 'center',
            color: 'var(--c-muted)',
            background: 'var(--c-bg)',
            minHeight: '60vh',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          Loading…
        </p>
      }
    >
      <WeeklyPageClient />
    </Suspense>
    </>
  );
}
