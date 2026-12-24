import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { hasAccess } from '@/lib/auth';
import { loadOsSnapshot } from '@/lib/os-data';
import { hasStore } from '@/lib/store';
import OsClient from './OsClient';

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
      <div style={{ minHeight: '100vh', background: '#0a0a0a', color: '#f5f5f5' }}>
        <div style={{ maxWidth: 560, margin: '0 auto', padding: '1rem 1rem 2rem', display: 'flex', flexDirection: 'column', gap: 16, lineHeight: 1.5 }}>
          <Link
            href="/"
            style={{
              alignSelf: 'flex-start',
              padding: '10px 18px',
              background: '#262626',
              color: '#f5f5f5',
              borderRadius: 8,
              fontSize: '0.9rem',
              textDecoration: 'none',
              fontWeight: 500,
            }}
          >
            ← Home
          </Link>
          <h1 style={{ margin: 0, fontFamily: '"Bebas Neue", sans-serif', fontSize: 40, lineHeight: 1, letterSpacing: '0.03em', fontWeight: 400 }}>
            Today
          </h1>
          <p style={{ margin: 0, background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem', color: '#a3a3a3' }}>
            Storage is not configured. Add the Redis values from .env.example, then open this page again.
          </p>
        </div>
      </div>
    );
  }
  const snapshot = await loadOsSnapshot();
  return <OsClient initial={snapshot} />;
}
