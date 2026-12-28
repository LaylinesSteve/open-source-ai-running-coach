import Link from 'next/link';
import { redirect } from 'next/navigation';
import HubBar from '@/app/components/HubBar';
import { hasAccess } from '@/lib/auth';
import { listAllPlansSummary } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function AdminPlansPage() {
  if (!(await hasAccess())) {
    redirect(`/app/unlock?next=${encodeURIComponent('/app/admin/plans')}`);
  }

  let plans: Awaited<ReturnType<typeof listAllPlansSummary>> = [];
  let error = '';
  try {
    plans = await listAllPlansSummary();
  } catch (e) {
    error = e instanceof Error ? e.message : 'Failed to load plans';
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--c-bg)',
        color: 'var(--c-text)',
        fontFamily: "'Syne', system-ui, sans-serif",
      }}
    >
      <HubBar tab="today" width={900} />
      <div style={{ padding: '2rem 1.5rem', maxWidth: 900, margin: '0 auto' }}>
      <h1
        style={{
          fontFamily: '"Bebas Neue", sans-serif',
          fontSize: '1.75rem',
          letterSpacing: '0.02em',
          marginBottom: '0.5rem',
        }}
      >
        Training plans
      </h1>
      <p style={{ color: 'var(--c-faint)', fontSize: '0.95rem', marginBottom: '2rem' }}>
        Plans created and runs logged. Click a plan to open it.
      </p>

      {error ? (
        <p style={{ color: 'var(--c-bad-text)' }}>{error}</p>
      ) : plans.length === 0 ? (
        <p style={{ color: 'var(--c-faint)' }}>No plans yet.</p>
      ) : (
        <div style={{ background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 8, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--c-line)' }}>
                <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 600 }}>Name</th>
                <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 600 }}>Race</th>
                <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 600 }}>Date</th>
                <th style={{ textAlign: 'right', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 600 }}>Runs logged</th>
                <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 600 }}>Created</th>
                <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 600 }}>Link</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id} style={{ borderBottom: '1px solid var(--c-line)' }}>
                  <td style={{ padding: '0.75rem', color: 'var(--c-text)' }}>{p.name}</td>
                  <td style={{ padding: '0.75rem', color: 'var(--c-muted)' }}>
                    {p.raceName}
                    {p.distance ? ` · ${p.distance}` : ''}
                  </td>
                  <td style={{ padding: '0.75rem', color: 'var(--c-muted)' }}>{p.raceDate}</td>
                  <td style={{ padding: '0.75rem', textAlign: 'right', color: p.runsLogged > 0 ? 'var(--c-good-text)' : 'var(--c-faint)' }}>
                    {p.runsLogged}
                  </td>
                  <td style={{ padding: '0.75rem', color: 'var(--c-faint)', fontSize: '0.85rem' }}>
                    {p.createdAt ? new Date(p.createdAt).toLocaleDateString() : '—'}
                  </td>
                  <td style={{ padding: '0.75rem' }}>
                    <Link
                      href={`/app/plan/${p.id}`}
                      style={{ color: 'var(--c-accent-text)', textDecoration: 'none', fontSize: '0.85rem' }}
                    >
                      Open plan →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p style={{ marginTop: '1.5rem', color: 'var(--c-faint)', fontSize: '0.8rem' }}>
        {plans.length} plan{plans.length === 1 ? '' : 's'} total
      </p>
      </div>
    </div>
  );
}
