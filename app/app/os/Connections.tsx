'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { gymTokenView } from '@/lib/gym';
import { GYM_CONNECT_PATH, STRAVA_DENIED_TEXT, type OsPlanInfo, type OsStatus } from '@/lib/os-types';
import { recoverySourceLines } from '@/lib/recovery';
import type { RecoverySnapshot } from '@/lib/recovery-types';
import ConnectBookmark from './ConnectBookmark';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const muted = { margin: 0, color: '#a3a3a3', fontSize: '0.9rem' } as const;
const alert = { margin: 0, color: '#f87171', fontSize: '0.9rem' } as const;
const small = { margin: 0, color: '#737373', fontSize: '0.82rem' } as const;
const AMBER = '#f59e0b';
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
 * The text for a failed gym sync. Token problems need the owner to act, so they get the fix, not the raw error.
 * The app has no sign-in. signin_failed, signin_limited and signin_shape are old codes that stored state can still hold.
 */
export function gymErrorText(code: string | undefined, message: string): string {
  switch (code) {
    case 'auth_expired':
      return 'Your StreamFit token has expired or was signed out. Connect again with the bookmark. The steps are under Connections.';
    case 'signin_unsupported':
    case 'signin_failed':
    case 'signin_limited':
    case 'signin_shape':
      return 'StreamFit sign-in needs a captcha, so the app cannot sign in with an email and PIN. Use the Connect StreamFit bookmark. The steps are under Connections.';
    case 'not_configured':
      return 'StreamFit is not connected yet. Follow the steps under Connections.';
    default:
      return message || 'StreamFit sync did not finish. Try again.';
  }
}

/** The text for a failed Strava sync. An error stored before the app had a text for a refused token gets that text too. */
export function stravaErrorText(message: string, source: OsStatus['strava']['source']): string {
  const refused = /^Strava activities request failed \((401|403)\)$/.test(message.trim());
  return refused && source ? STRAVA_DENIED_TEXT[source] : message;
}

const steps = { margin: 0, paddingLeft: '1.2rem', display: 'flex', flexDirection: 'column', gap: 6, color: '#a3a3a3', fontSize: '0.9rem' } as const;

/** The other way to connect: the three token values as env values. It needs DevTools and the hosting settings. */
function EnvSteps() {
  return (
    <ol style={steps}>
      <li>
        Open <code>go.streamfitness.live</code> in your browser and sign in to your gym account.
      </li>
      <li>
        Open DevTools &gt; Application &gt; Local Storage &gt; <code>https://go.streamfitness.live</code>.
      </li>
      <li>
        Copy the values of <code>access-token</code>, <code>client</code> and <code>uid</code>.
      </li>
      <li>
        Where your app is hosted, set <code>STREAMFIT_ACCESS_TOKEN</code>, <code>STREAMFIT_CLIENT</code> and <code>STREAMFIT_UID</code> to these values. Then redeploy.
      </li>
      <li>A token that the bookmark stored is used before these values.</li>
    </ol>
  );
}

/** The main way to connect or renew: the Connect StreamFit bookmark. StreamFit's sign-in needs a captcha, so the app has no sign-in. */
function ConnectSteps() {
  return (
    <>
      <ol style={steps}>
        <li>
          Drag this button to the bookmarks bar of your browser. Ctrl+Shift+B (Cmd+Shift+B on a Mac) shows the bar.
          <span style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '6px 0 2px' }}>
            <ConnectBookmark />
          </span>
        </li>
        <li>
          Open{' '}
          <a href="https://go.streamfitness.live" target="_blank" rel="noopener noreferrer" style={{ color: '#e85d04' }}>
            go.streamfitness.live
          </a>{' '}
          and sign in to your gym account.
        </li>
        <li>On the StreamFit site, click the bookmark. A new tab opens and shows your StreamFit account. Select Connect this account there, and the app stores the token.</li>
        <li>
          <strong style={{ color: '#f5f5f5' }}>Do not log out of StreamFit in that browser.</strong> A logout ends the token. You can close the tab.
        </li>
      </ol>
      <p style={small}>
        The bookmark reads the token of your StreamFit sign-in and gives it to this app only. The app stores it encrypted. A token stays valid until StreamFit ends the sign-in (about 6 weeks). The app
        cannot sign in with your email and PIN: StreamFit&apos;s sign-in needs a captcha, and a server cannot get a captcha token. The history of your browser can keep the address that the bookmark
        opens, and that address has the token. Use the bookmark in your own browser only.
      </p>
      <p style={small}>
        No bookmarks bar?{' '}
        {/* A full page load, not a router link: the Back button then loads this page again, with the new token status. */}
        <a href={GYM_CONNECT_PATH} style={{ color: '#e85d04' }}>
          Enter the values by hand
        </a>
        .
      </p>
      <details>
        <summary style={{ ...small, cursor: 'pointer' }}>Other way: environment values</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8 }}>
          <EnvSteps />
        </div>
      </details>
    </>
  );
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

  const router = useRouter();
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState('');

  /** Remove the token that the bookmark stored. The env values, when set, stay in use. */
  async function disconnect() {
    if (disconnecting || !window.confirm('Remove the stored StreamFit token from this app?')) return;
    setDisconnecting(true);
    setDisconnectError('');
    try {
      const res = await fetch('/api/os/gym/token', { method: 'DELETE' });
      if (res.ok) router.refresh();
      else setDisconnectError('The token was not removed. Try again.');
    } catch {
      setDisconnectError('The token was not removed. Check your connection and try again.');
    }
    setDisconnecting(false);
  }

  const { gym, strava } = status;
  const token = gymTokenView(gym.tokenExpiresAt, now);
  // A 401 ends the token before its date (a logout in the browser does this), so the last error counts too.
  const tokenExpired = gym.lastError?.code === 'auth_expired' || token.state === 'expired';
  const stravaError = strava.lastError ? stravaErrorText(strava.lastError, strava.source) : '';
  const sourceLines = recoverySourceLines(recovery.sources);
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
        .os-disconnect:hover:not(:disabled) { color: #f5f5f5; }
      `}</style>
      <h2 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontWeight: 400, fontSize: '1.4rem', letterSpacing: '0.03em' }}>CONNECTIONS</h2>
      <div className="os-conn" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Row title="StreamFit (gym)">
          {gym.configured ? (
            <>
              <p style={{ margin: 0, fontSize: '0.92rem' }}>
                <span style={{ color: gym.lastError || tokenExpired ? '#a3a3a3' : '#22c55e' }}>{tokenExpired ? 'Token expired' : gym.saved ? 'Connected (token of your browser)' : 'Connected (environment values)'}</span>
              </p>
              <p style={{ ...muted, fontVariantNumeric: 'lining-nums tabular-nums' }}>
                {gym.lastSyncAt ? `Last sync ${gymSynced || '…'}` : 'Not synced yet'} · {gym.stored} {gym.stored === 1 ? 'class' : 'classes'} stored
              </p>
              {tokenExpired ? (
                <p role="alert" style={alert}>
                  {token.state === 'expired' ? token.text : 'Gym token expired or signed out. Connect again with the bookmark.'}
                </p>
              ) : token.text ? (
                <p style={{ ...muted, color: token.state === 'soon' ? AMBER : muted.color, fontVariantNumeric: 'lining-nums tabular-nums' }}>
                  {token.text}
                  {token.state === 'soon' ? '. Renew before that date: sign in on the StreamFit site again, then click the bookmark.' : ''}
                </p>
              ) : (
                gym.lastSyncAt && !gym.lastError && <p style={small}>The end date of the gym token is not known. A token stays valid for some weeks.</p>
              )}
              {gym.lastError && gym.lastError.code !== 'auth_expired' && (
                <p role="alert" style={alert}>
                  {gymErrorText(gym.lastError.code, gym.lastError.message)}
                </p>
              )}
              {tokenExpired || token.state === 'soon' ? (
                <ConnectSteps />
              ) : (
                <details>
                  <summary style={{ ...small, cursor: 'pointer' }}>Renew or connect again</summary>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8 }}>
                    <ConnectSteps />
                  </div>
                </details>
              )}
              {gym.saved && (
                <button
                  type="button"
                  className="os-disconnect"
                  disabled={disconnecting}
                  onClick={() => void disconnect()}
                  style={{
                    alignSelf: 'flex-start',
                    minHeight: 44,
                    padding: 0,
                    border: 'none',
                    background: 'transparent',
                    color: '#a3a3a3',
                    fontSize: '0.88rem',
                    textDecoration: 'underline',
                    cursor: disconnecting ? 'default' : 'pointer',
                    opacity: disconnecting ? 0.6 : 1,
                  }}
                >
                  {disconnecting ? 'Working…' : 'Disconnect'}
                </button>
              )}
              {disconnectError && (
                <p role="alert" style={alert}>
                  {disconnectError}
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
              {gym.signInOnly && (
                <p role="alert" style={{ ...alert, color: AMBER }}>
                  <code>STREAMFIT_EMAIL</code> and <code>STREAMFIT_PASSWORD</code> are set, but the app cannot use them: StreamFit&apos;s sign-in needs a captcha. Remove them and use the bookmark.
                </p>
              )}
              {gym.lastError?.code === 'auth_expired' && (
                <p role="alert" style={alert}>
                  The gym token expired or was signed out. Connect again with the bookmark.
                </p>
              )}
              <p style={muted}>Not connected. Connect your own gym account:</p>
              <ConnectSteps />
              <p style={muted}>
                For the class schedule, set <code>STREAMFIT_CHANNEL_ID</code> to the number in go.streamfitness.live/channel/view/&lt;id&gt;.
              </p>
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
          {stravaError && (
            <p role="alert" style={alert}>
              {stravaError}
            </p>
          )}
          {plan && stravaError === STRAVA_DENIED_TEXT.plan && (
            <Link href={`/app/plan/${plan.id}`} style={link}>
              Open the plan
            </Link>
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
              {sourceLines.length > 0 && (
                <>
                  <p style={small}>What Garmin answered in the last sync (status, rows and key names, no values):</p>
                  <ul style={{ ...small, color: '#a3a3a3', listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: 4, overflowWrap: 'anywhere', fontVariantNumeric: 'lining-nums tabular-nums' }}>
                    {sourceLines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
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
