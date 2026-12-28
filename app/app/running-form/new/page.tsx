import type { Metadata } from 'next';
import Link from 'next/link';
import FormCheckImage from '@/app/components/FormCheckImage';
import { SavedRecordLink, StartRecordButton } from '../../SavedRecord';
import { FORM_RECORD_KEY } from '@/lib/form-record';

export const metadata: Metadata = {
  title: 'Running form analysis',
  description:
    'See how your cadence, ground contact time, stride and vertical oscillation change at the same pace, from your watch’s .fit files or your Garmin account. Then ask AI what to work on.',
};

const homeLink = {
  alignSelf: 'flex-start',
  padding: '10px 18px',
  background: '#262626',
  color: '#f5f5f5',
  borderRadius: 8,
  fontSize: '0.9rem',
  textDecoration: 'none',
  fontWeight: 500,
} as const;

/** Entry point for running form analysis. */
export default function NewFormPage() {
  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', color: '#f5f5f5' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '1rem 1rem 2rem', display: 'flex', flexDirection: 'column', gap: 16, lineHeight: 1.5 }}>
        <Link href="/" style={homeLink}>
          ← Home
        </Link>
        <h1 style={{ margin: 0, fontFamily: '"Bebas Neue", sans-serif', fontSize: 40, lineHeight: 1, letterSpacing: '0.03em', fontWeight: 400 }}>
          Running form analysis
        </h1>
        <FormCheckImage style={{ borderRadius: 12 }} />
        <p style={{ margin: 0, color: '#a3a3a3' }}>
          See how your cadence, ground contact time, stride and bounce change week by week, compared at the same pace so a fast or slow month doesn&apos;t skew it. Spot where your form fades late in long runs, then ask the AI coach what to work on.
        </p>
        <p style={{ margin: 0, color: '#a3a3a3' }}>
          Upload the .fit files from your watch. Your files are read right here in your browser, and only the form numbers are saved. No GPS, no sign-up.
        </p>
        <p style={{ margin: 0, color: '#a3a3a3' }}>
          Or film 10–20 seconds of running for a video form check. From the side it shows your landing, knee bend, lean and bounce. From behind it shows hip drop, knee angle, step width and heel whip, left against right. The video is read on your device too.
        </p>
        <p style={{ margin: 0, color: '#a3a3a3' }}>
          You get your own private page. Bookmark it to come back.
        </p>
        <StartRecordButton
          storageKey={FORM_RECORD_KEY}
          apiUrl="/api/running-form"
          basePath="/app/running-form"
          label="Get started"
          failure="Could not start your form page. Try again."
        />
        <SavedRecordLink storageKey={FORM_RECORD_KEY} basePath="/app/running-form" label="Open my form page" style={{ color: '#e85d04' }} />
      </div>
    </div>
  );
}
