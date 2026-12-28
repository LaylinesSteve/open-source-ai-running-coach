'use client';

import { T, buttonPrimary } from '../theme';
import ThemeToggle from '@/app/components/ThemeToggle';

const POINTS = [
  { color: T.orange, text: 'A plan that fits the week you really have' },
  { color: T.green, text: 'One page a day: what to run, how to fuel, when to back off' },
  { color: T.text, text: 'A coach that reads your training before it talks' },
];

/** The first screen of the Athlete OS for a new user: one button, no form. */
export default function WelcomeClient({ error }: { error?: string }) {
  const start = () => {
    let zone = '';
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
    } catch {
      zone = '';
    }
    window.location.href = '/api/auth/strava/signin' + (zone ? `?tz=${encodeURIComponent(zone)}` : '');
  };
  return (
    <main style={{ minHeight: '100dvh', background: T.bg, color: T.text, fontFamily: T.body, fontSize: 15, lineHeight: 1.5 }}>
      <div style={{ maxWidth: T.column, minHeight: '100dvh', margin: '0 auto', padding: '14px 24px 28px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <ThemeToggle />
        </div>
        <span style={{ fontFamily: T.display, fontSize: 22, letterSpacing: '0.08em', color: T.orangeText }}>ATHLETE OS</span>
        <h1 style={{ margin: 0, fontFamily: T.display, fontWeight: 400, fontSize: 60, lineHeight: 0.95, letterSpacing: '0.01em' }}>YOUR NEXT ULTRA STARTS WITH TODAY.</h1>
        <p style={{ margin: 0, color: T.muted, fontSize: 16 }}>Connect once. In about 10 seconds, see what your training says about you.</p>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {POINTS.map((p) => (
            <li key={p.text} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <span aria-hidden="true" style={{ flex: 'none', width: 10, height: 10, marginTop: 6, borderRadius: '50%', background: p.color }} />
              <span>{p.text}</span>
            </li>
          ))}
        </ul>
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {error && (
            <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
              {error}
            </p>
          )}
          <button type="button" onClick={start} style={{ ...buttonPrimary, minHeight: 54, fontSize: 17, borderRadius: 12 }}>
            Connect with Strava
          </button>
          <p style={{ margin: 0, textAlign: 'center', color: T.muted, fontSize: 13 }}>No password and no form. We read your activities, nothing else.</p>
          {/* The owner of the site has a passkey, not a Strava account here. */}
          <a href="/app/unlock?next=%2Fapp%2Fos" style={{ alignSelf: 'center', display: 'inline-flex', alignItems: 'center', minHeight: T.tap, color: T.muted, fontSize: 13, textUnderlineOffset: 3 }}>
            Have a passkey? Sign in here
          </a>
        </div>
      </div>
    </main>
  );
}
