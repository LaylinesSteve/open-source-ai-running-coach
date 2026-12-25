import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { hasAccess } from '@/lib/auth';
import { loadOsSnapshot } from '@/lib/os-data';
import { hasStore } from '@/lib/store';
import OsClient from './OsClient';
import { T, card } from './theme';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Today',
  robots: { index: false },
};

export default async function OsPage() {
  if (!(await hasAccess())) {
    redirect('/app/unlock?next=' + encodeURIComponent('/app/os'));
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
  const snapshot = await loadOsSnapshot();
  return <OsClient initial={snapshot} />;
}
