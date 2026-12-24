'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import type { OsPlanInfo, OsStatus } from '@/lib/os-types';
import type { RecoverySnapshot } from '@/lib/recovery-types';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const muted = { margin: 0, color: '#a3a3a3', fontSize: '0.9rem' } as const;
const alert = { margin: 0, color: '#f87171', fontSize: '0.9rem' } as const;
const link = { color: '#e85d04', fontSize: '0.92rem' } as const;
const README_RECOVERY = 'https://github.com/LaylinesSteve/open-source-ai-running-coach#garmin-recovery';

/** "2 h ago" for an ISO time. `now` is epoch ms. */
export function timeAgo(iso: string | undefined, now: number): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return '';
  const min = Math.max(0, Math.round((now - at) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hours = Math.round(min / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/**
 * The text for a failed gym sync. Sign-in problems need the owner to act, so they get the fix, not the raw error.
 * `configured` tells which methods the server already tried.
 */
export function gymErrorText(code: string | undefined, message: string, configured: OsStatus['gym']['configured']): string {
  const hasPassword = configured === 'password' || configured === 'both';
  switch (code) {
    case 'auth_expired':
      return hasPassword
        ? 'Your StreamFit sign-in expired and the app could not sign in again. Check STREAMFIT_EMAIL and STREAMFIT_PASSWORD, or paste new token values.'
        : 'Your StreamFit sign-in expired. Paste new values, or set the email and password.';
    case 'signin_failed':
      return 'StreamFit did not accept the email and password. Check STREAMFIT_EMAIL and STREAMFIT_PASSWORD, or paste new token values.';
    case 'signin_limited':
      return 'The app tried to sign in to StreamFit too many times this hour. Wait an hour, then sync again.';
    case 'signin_shape':
      return 'StreamFit answered the sign-in in a way this app does not know. Paste the token values (Option A) to reconnect.';
    case 'not_configured':
      return 'StreamFit is not connected yet. Follow the steps under Connections.';
    default:
      return message || 'StreamFit sync did not finish. Try again.';
  }
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 12, borderTop: '1px solid #262626' }}>
      <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>{title}</h3>
      {children}
    </div>
  );
}

export default function Connections({
  status,
  plan,
  recovery,
  onImport,
  importing,
  importProgress,
}: {
  status: OsStatus;
  plan: OsPlanInfo | null;
  recovery: RecoverySnapshot;
  onImport: () => void;
  importing: boolean;
  importProgress: string;
}) {
  // The clock is read after mount so the server and the browser render the same text.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
  }, [status]);

  const { gym, strava } = status;
  const needsImport = !gym.backfillDone || gym.pendingDetails > 0;
  const gymSynced = now !== null ? timeAgo(gym.lastSyncAt, now) : '';
  const stravaSynced = now !== null ? timeAgo(strava.lastSyncAt, now) : '';
  const recoverySynced = now !== null ? timeAgo(recovery.lastSyncAt, now) : '';

  return (
    <section style={{ background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <style>{`
        .os-conn code { font-size: 0.85em; color: #f5f5f5; overflow-wrap: anywhere; }
        .os-conn a:hover { text-decoration-thickness: 2px; }
        .os-import:hover:not(:disabled) { border-color: #a3a3a3; }
      `}</style>
      <h2 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontWeight: 400, fontSize: '1.4rem', letterSpacing: '0.03em' }}>CONNECTIONS</h2>
      <div className="os-conn" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Row title="StreamFit (gym)">
          {gym.configured ? (
            <>
              <p style={{ margin: 0, fontSize: '0.92rem' }}>
                <span style={{ color: gym.lastError ? '#a3a3a3' : '#22c55e' }}>
                  Connected ({gym.configured === 'token' ? 'pasted tokens' : gym.configured === 'password' ? 'sign-in' : 'pasted tokens, with sign-in as backup'})
                </span>
              </p>
              <p style={{ ...muted, fontVariantNumeric: 'lining-nums tabular-nums' }}>
                {gym.lastSyncAt ? `Last sync ${gymSynced || '…'}` : 'Not synced yet'} · {gym.stored} {gym.stored === 1 ? 'class' : 'classes'} stored
              </p>
              {gym.lastError && (
                <p role="alert" style={alert}>
                  {gymErrorText(gym.lastError.code, gym.lastError.message, gym.configured)}
                </p>
              )}
              {gym.configured === 'token' && !gym.lastError && (
                <p style={{ ...muted, fontSize: '0.82rem', color: '#737373' }}>
                  Pasted tokens stop working after some weeks. Add <code>STREAMFIT_EMAIL</code> and <code>STREAMFIT_PASSWORD</code> and the app signs in again by itself.
                </p>
              )}
              {!gym.channel && (
                <p style={muted}>
                  The class schedule needs <code>STREAMFIT_CHANNEL_ID</code>: the number in your gym&apos;s link, go.streamfitness.live/channel/view/&lt;id&gt;.
                </p>
              )}
              {needsImport && (
                <button
                  type="button"
                  className="os-import"
                  disabled={importing}
                  onClick={onImport}
                  style={{
                    alignSelf: 'flex-start',
                    minHeight: 44,
                    padding: '0 18px',
                    borderRadius: 8,
                    border: '1px solid #525252',
                    background: 'transparent',
                    color: '#f5f5f5',
                    fontSize: '0.92rem',
                    fontWeight: 600,
                    cursor: importing ? 'default' : 'pointer',
                    opacity: importing ? 0.6 : 1,
                  }}
                >
                  {importing ? 'Working…' : 'Import gym history'}
                </button>
              )}
              {importProgress && (
                <p role="status" style={{ ...muted, fontVariantNumeric: 'lining-nums tabular-nums' }}>
                  {importProgress}
                </p>
              )}
            </>
          ) : (
            <>
              <p style={muted}>Not connected. Add these values where your app is hosted, then redeploy. Either option works; with both, the app signs in again by itself when a token expires.</p>
              <ul style={{ margin: 0, paddingLeft: '1.1rem', display: 'flex', flexDirection: 'column', gap: 8, color: '#a3a3a3', fontSize: '0.9rem' }}>
                <li>
                  <strong style={{ color: '#f5f5f5' }}>Option A, paste tokens.</strong> Sign in at your gym&apos;s StreamFit page, open DevTools &gt; Application &gt; Local Storage, and copy <code>access-token</code>, <code>client</code> and <code>uid</code> into <code>STREAMFIT_ACCESS_TOKEN</code>, <code>STREAMFIT_CLIENT</code> and <code>STREAMFIT_UID</code>.
                </li>
                <li>
                  <strong style={{ color: '#f5f5f5' }}>Option B, sign-in.</strong> Set <code>STREAMFIT_EMAIL</code> and <code>STREAMFIT_PASSWORD</code>. You never need a browser session, and the tokens are stored encrypted.
                </li>
                <li>
                  <strong style={{ color: '#f5f5f5' }}>Class schedule.</strong> Set <code>STREAMFIT_CHANNEL_ID</code> to the number in go.streamfitness.live/channel/view/&lt;id&gt;.
                </li>
              </ul>
            </>
          )}
        </Row>

        <Row title="Strava">
          {strava.source === 'plan' && <p style={{ margin: 0, fontSize: '0.92rem', color: '#22c55e' }}>Using the Strava connection of your plan</p>}
          {strava.source === 'env' && (
            <p style={{ margin: 0, fontSize: '0.92rem', color: '#22c55e' }}>
              Using <code>STRAVA_REFRESH_TOKEN</code>
            </p>
          )}
          {strava.source === null &&
            (plan ? (
              <Link href={`/app/plan/${plan.id}`} style={link}>
                Connect Strava on your plan
              </Link>
            ) : (
              <p style={muted}>
                Connect Strava on your plan. Link a plan first with <code>OS_PLAN_ID</code>.
              </p>
            ))}
          {strava.source !== null && strava.lastSyncAt && <p style={muted}>Last sync {stravaSynced || '…'}</p>}
          {strava.lastError && (
            <p role="alert" style={alert}>
              {strava.lastError}
            </p>
          )}
        </Row>

        <Row title="Garmin recovery">
          {recovery.configured ? (
            <>
              <p style={{ margin: 0, fontSize: '0.92rem', color: recovery.lastError ? '#a3a3a3' : '#22c55e' }}>
                Using <code>GARMIN_PERSONAL_API_KEY</code>
              </p>
              <p style={{ ...muted, fontVariantNumeric: 'lining-nums tabular-nums' }}>
                {recovery.lastSyncAt ? `Last sync ${recoverySynced || '…'}` : 'Not synced yet. Select Sync at the top of the page.'}
              </p>
              {recovery.lastError && (
                <p role="alert" style={alert}>
                  {recovery.lastError}
                </p>
              )}
            </>
          ) : (
            <>
              <p style={muted}>
                Not connected. Today&apos;s notes can use your HRV, sleep, Body Battery and resting heart rate. Create a key at Garmin Connect &gt; Settings &gt; Personal API tokens, set{' '}
                <code>GARMIN_PERSONAL_API_KEY</code> to that key where your app is hosted, then redeploy.
              </p>
              <a href={README_RECOVERY} target="_blank" rel="noopener noreferrer" style={link}>
                Setup steps and what is read
              </a>
            </>
          )}
        </Row>

        {plan && (
          <Row title="Plan">
            <p style={muted}>
              {plan.raceName}
              {plan.weekNum >= 1 && plan.weekNum <= plan.totalWeeks ? ` · week ${plan.weekNum} of ${plan.totalWeeks}` : ''}
            </p>
            {!plan.private && (
              <p style={muted}>
                Add this plan id to <code>GARMIN_PLAN_IDS</code> so the plan coach can see your gym classes.
              </p>
            )}
            <Link href={`/app/plan/${plan.id}/sync`} style={link}>
              Sync plan and re-balance the week
            </Link>
          </Row>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 20px', paddingTop: 12, borderTop: '1px solid #262626' }}>
          <Link href="/app/strength" style={link}>
            Strength session
          </Link>
          <Link href="/app/running-form" style={link}>
            Running form
          </Link>
        </div>
      </div>
    </section>
  );
}
