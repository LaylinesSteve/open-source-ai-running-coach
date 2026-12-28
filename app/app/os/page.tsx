import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { resolveOsActor } from '@/lib/os-access';
import { runAsActor } from '@/lib/os-actor';
import { getOnboard } from '@/lib/os-onboard';
import { signupOpen } from '@/lib/users';
import { loadOsSnapshot } from '@/lib/os-data';
import { hasStore } from '@/lib/store';
import OsClient from './OsClient';
import { T, card } from './theme';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Today',
  robots: { index: false },
  // "Add to Home Screen" on a phone installs this page as an app: its own icon, its own name, no address bar.
  manifest: '/os/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Athlete OS', statusBarStyle: 'default' },
  // The browser tab shows the icon of the installed app, not the icon of the site.
  icons: {
    icon: [
      { url: '/os/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/os/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/os/apple-icon-180.png', sizes: '180x180' }],
  },
};

/** The browser bar and the app's status bar take the ground of the page, by the mode of the device. */
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FFFFFF' },
    { media: '(prefers-color-scheme: dark)', color: '#0A0A0A' },
  ],
};

export default async function OsPage() {
  const who = await resolveOsActor();
  if (!who) {
    // With sign-up open, a new visitor starts at the welcome screen. Without it, only the owner's passkey opens the page.
    redirect(signupOpen() ? '/app/os/welcome' : '/app/unlock?next=' + encodeURIComponent('/app/os'));
  }
  if (!hasStore()) {
    return (
      <div style={{ minHeight: '100vh', background: T.bg, color: T.text, fontFamily: T.body, fontSize: 15, lineHeight: 1.5 }}>
        <div style={{ maxWidth: T.column, margin: '0 auto', padding: '8px 20px 32px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <Link
            href="/"
            style={{ display: 'inline-flex', alignItems: 'center', alignSelf: 'flex-start', minHeight: T.tap, color: T.muted, fontSize: 14, fontWeight: 600, textUnderlineOffset: 3 }}
          >
            <span aria-hidden="true">←&nbsp;</span>Home
          </Link>
          <h1 style={{ margin: 0, fontFamily: T.display, fontSize: 48, lineHeight: 1, letterSpacing: '0.02em', fontWeight: 400 }}>Today</h1>
          <p style={{ ...card, margin: 0, color: T.muted }}>
            Storage is not configured. Add the Redis values from .env.example, then open this page again.
          </p>
        </div>
      </div>
    );
  }
  // A new user does the setup first: the findings, then four short questions.
  if (who.actor.kind === 'user' && !(await runAsActor(who.actor, () => getOnboard())).doneAt) redirect('/app/os/start');
  const snapshot = await runAsActor(who.actor, () => loadOsSnapshot());
  return <OsClient initial={snapshot} />;
}
