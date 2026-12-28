import { redirect } from 'next/navigation';
import { getPlan } from '@/lib/store';
import { canAccessPlan } from '@/lib/auth';
import Link from 'next/link';
import { stravaActivityLabel } from '@/lib/strava';
import SyncButton from '../SyncButton';
import AddRunButton from '../AddRunButton';
import AdaptButton from '../AdaptButton';
import HubBar from '@/app/components/HubBar';

function formatDuration(sec?: number): string {
  if (sec == null) return '';
  const m = Math.floor(sec / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m`;
  return `${m} min`;
}

export default async function SyncPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!(await canAccessPlan(id))) {
    redirect(`/app/unlock?next=${encodeURIComponent(`/app/plan/${id}/sync`)}`);
  }
  const plan = await getPlan(id);
  if (!plan) redirect('/app/form');

  const hasStrava = !!plan.stravaRefreshToken || !!plan.ownerUserId;
  const syncResult = plan.syncResult;
  const lastSyncAt = plan.lastSyncAt;
  const runLog = (plan.runLog ?? []).slice().sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div style={{ minHeight: '100vh', background: 'var(--c-bg)', color: 'var(--c-text)' }}>
      <HubBar tab="plan" width={720}>
        <Link href={`/app/plan/${id}`} className="hub-link">
          Back to plan
        </Link>
      </HubBar>
    <div
      style={{
        padding: '1.5rem 1.5rem 2rem',
        maxWidth: 720,
        margin: '0 auto',
      }}
    >
      <h1 style={{ fontFamily: '"Bebas Neue", sans-serif', fontSize: '1.75rem', letterSpacing: '0.02em', marginBottom: '0.5rem' }}>
        Training log
      </h1>
      <p style={{ color: 'var(--c-muted)', fontSize: '0.95rem', marginBottom: '2rem' }}>
        All Strava activities sync here (runs, rides, and more—each row shows the type). Sessions before plan week 1 are labeled Baseline for fitness context; they are not merged into week 1 on your calendar. Planned-run matching uses activities from plan week 1 onward only.
      </p>

      {!hasStrava && (
        <p style={{ color: 'var(--c-faint)', marginBottom: '1rem' }}>This plan doesn't have Strava connected. You can still add runs manually below.</p>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: '1rem' }}>
        {hasStrava && <SyncButton planId={id} />}
        <AddRunButton planId={id} />
        <AdaptButton planId={id} />
      </div>
      {hasStrava && lastSyncAt && syncResult && (
            <p style={{ marginBottom: '1rem', color: 'var(--c-faint)', fontSize: '0.9rem' }}>
              Last synced {new Date(lastSyncAt).toLocaleString()} — {syncResult.summary}
            </p>
      )}

          <h2 style={{ fontSize: '1.1rem', fontWeight: 600, marginTop: '2.5rem', marginBottom: '0.75rem' }}>Activity log</h2>
          {runLog.length === 0 ? (
            <p style={{ color: 'var(--c-faint)', fontSize: '0.9rem' }}>No activities yet. Sync Strava or add a run above.</p>
          ) : (
            <div style={{ background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 8, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--c-line)' }}>
                    <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 500 }}>Date</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 500 }}>Week</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 500 }}>Type</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 500 }}>Name</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 500 }}>Distance</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 500 }}>Time</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem', color: 'var(--c-faint)', fontWeight: 500 }}>RPE</th>
                  </tr>
                </thead>
                <tbody>
                  {runLog.map((r, i) => (
                    <tr key={r.stravaId !== 0 ? r.stravaId : `manual-${r.date}-${i}`} style={{ borderBottom: '1px solid var(--c-line)' }}>
                      <td style={{ padding: '0.75rem', color: 'var(--c-muted)' }}>{r.dayLabel}</td>
                      <td style={{ padding: '0.75rem', color: r.weekNum === 0 ? 'var(--c-faint)' : undefined }}>
                        {r.weekNum === 0 ? 'Baseline' : r.weekNum}
                      </td>
                      <td style={{ padding: '0.75rem', color: 'var(--c-accent-text)', fontSize: '0.8rem' }}>
                        {r.activityType != null && r.activityType !== ''
                          ? stravaActivityLabel({ sport_type: r.activityType, type: r.activityType })
                          : 'Run'}
                      </td>
                      <td style={{ padding: '0.75rem' }}>
                        <span style={{ color: 'var(--c-text)' }}>{r.name}</span>
                        {r.note && <span style={{ display: 'block', fontSize: '0.8rem', color: 'var(--c-faint)', marginTop: 2 }}>{r.note}</span>}
                      </td>
                      <td style={{ padding: '0.75rem', textAlign: 'right', color: 'var(--c-good-text)' }}>
                        {r.distanceMi > 0 ? `${r.distanceMi} mi` : '—'}
                      </td>
                      <td style={{ padding: '0.75rem', textAlign: 'right', color: 'var(--c-muted)' }}>{formatDuration(r.movingTimeSec)}</td>
                      <td style={{ padding: '0.75rem', textAlign: 'right', color: 'var(--c-muted)' }}>{r.perceivedIntensity != null ? r.perceivedIntensity : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
    </div>
    </div>
  );
}
