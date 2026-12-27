'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { gymTokenView } from '@/lib/gym';
import { GYM_CONNECT_PATH, STRAVA_DENIED_TEXT, type OsPlanInfo, type OsStatus } from '@/lib/os-types';
import { recoverySourceLines } from '@/lib/recovery';
import type { RecoverySnapshot } from '@/lib/recovery-types';
import ConnectBookmark from './ConnectBookmark';
import GarminConnect from './GarminConnect';
import { T, buttonSecondary, card, cardTitle } from './theme';

const muted = { margin: 0, color: T.muted, fontSize: 14 } as const;
const alert = { margin: 0, color: T.redText, fontSize: 14 } as const;
const small = { margin: 0, color: T.muted, fontSize: 13 } as const;
const state = { margin: 0, color: T.text, fontSize: 15, fontWeight: 600 } as const;
const link = { display: 'inline-flex', alignItems: 'center', alignSelf: 'flex-start', minHeight: T.tap, color: T.orangeText, fontSize: 15, fontWeight: 600 } as const;
const inlineLink = { color: T.orangeText, fontWeight: 600 } as const;
/** The summary stays a list item, so the browser keeps its marker. The padding gives the tap height. */
const summary = { ...small, padding: '14px 0', cursor: 'pointer', fontWeight: 600, color: T.text } as const;
const codeStyle = { fontSize: '0.9em', color: T.text, overflowWrap: 'anywhere' } as const;
/** The diagnostic lines are data, so they use the mono font of the system. The theme has no mono family. */
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

type Conn = 'connected' | 'none' | 'soon' | 'error';
/** The status of a connection: a dot and a word, so color is not the only sign. */
const CONN: Record<Conn, { word: string; dot: string; text: string }> = {
  connected: { word: 'connected', dot: T.green, text: T.greenText },
  none: { word: 'not connected', dot: T.grey, text: T.muted },
  soon: { word: 'expires soon', dot: T.orange, text: T.orangeText },
  error: { word: 'error', dot: T.red, text: T.redText },
};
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

const steps = { margin: 0, paddingLeft: '1.4rem', display: 'flex', flexDirection: 'column', gap: 8, color: T.text, fontSize: 14, lineHeight: 1.5, fontVariantNumeric: T.nums } as const;

function Code({ children }: { children: ReactNode }) {
  return <code style={codeStyle}>{children}</code>;
}

/** The other way to connect: the three token values as env values. It needs DevTools and the hosting settings. */
function EnvSteps() {
  return (
    <ol style={steps}>
      <li>
        Open <Code>go.streamfitness.live</Code> in your browser and sign in to your gym account.
      </li>
      <li>
        Open DevTools &gt; Application &gt; Local Storage &gt; <Code>https://go.streamfitness.live</Code>.
      </li>
      <li>
        Copy the values of <Code>access-token</Code>, <Code>client</Code> and <Code>uid</Code>.
      </li>
      <li>
        Where your app is hosted, set <Code>STREAMFIT_ACCESS_TOKEN</Code>, <Code>STREAMFIT_CLIENT</Code> and <Code>STREAMFIT_UID</Code> to these values. Then redeploy.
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
          <a href="https://go.streamfitness.live" target="_blank" rel="noopener noreferrer" style={inlineLink}>
            go.streamfitness.live
          </a>{' '}
          and sign in to your gym account.
        </li>
        <li>On the StreamFit site, click the bookmark. A new tab opens and shows your StreamFit account. Select Connect this account there, and the app stores the token.</li>
        <li>
          <strong>Do not log out of StreamFit in that browser.</strong> A logout ends the token. You can close the tab.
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
        <a href={GYM_CONNECT_PATH} style={inlineLink}>
          Enter the values by hand
        </a>
        .
      </p>
      <details>
        <summary style={summary}>Other way: environment values</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8 }}>
          <EnvSteps />
        </div>
      </details>
    </>
  );
}

function Row({ title, conn, children }: { title: string; conn?: Conn; children: ReactNode }) {
  const status = conn ? CONN[conn] : null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 14, borderTop: `1px solid ${T.line}` }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 12px' }}>
        <h3 style={{ margin: 0, fontFamily: T.display, fontSize: 20, fontWeight: 400, letterSpacing: '0.03em', lineHeight: 1.1, color: T.text }}>{title}</h3>
        {status && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: status.text, whiteSpace: 'nowrap' }}>
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: status.dot }} />
            {status.word}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

export default function Connections({
  account,
  today,
  status,
  plan,
  recovery,
  onImport,
  importing,
  importProgress,
}: {
  /** 'user': a signed-in user. The Strava row and the user's own Garmin row show. The gym row and the owner's setup texts do not. */
  account?: 'user';
  /** The athlete's day, for the first read of the watch after a connect. */
  today: string;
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
  const isUser = account === 'user';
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
  const gymConn: Conn = !gym.configured ? 'none' : tokenExpired || gym.lastError ? 'error' : token.state === 'soon' ? 'soon' : 'connected';
  const stravaConn: Conn = strava.source === null ? 'none' : stravaError ? 'error' : 'connected';
  const garminConn: Conn = !recovery.configured ? 'none' : recovery.lastError ? 'error' : 'connected';

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={cardTitle}>CONNECTIONS</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!isUser && (
        <Row title="StreamFit (gym)" conn={gymConn}>
          {gym.configured ? (
            <>
              <p style={state}>{tokenExpired ? 'Token expired' : gym.saved ? 'Connected (token of your browser)' : 'Connected (environment values)'}</p>
              <p style={{ ...muted, fontVariantNumeric: T.nums }}>
                {gym.lastSyncAt ? `Last sync ${gymSynced || '…'}` : 'Not synced yet'} · {gym.stored} {gym.stored === 1 ? 'class' : 'classes'} stored
              </p>
              {tokenExpired ? (
                <p role="alert" style={alert}>
                  {token.state === 'expired' ? token.text : 'Gym token expired or signed out. Connect again with the bookmark.'}
                </p>
              ) : token.text ? (
                <p style={{ ...muted, color: token.state === 'soon' ? T.orangeText : muted.color, fontVariantNumeric: T.nums }}>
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
                  <summary style={summary}>Renew or connect again</summary>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8 }}>
                    <ConnectSteps />
                  </div>
                </details>
              )}
              {gym.saved && (
                <button
                  type="button"
                  disabled={disconnecting}
                  onClick={() => void disconnect()}
                  style={{
                    alignSelf: 'flex-start',
                    minHeight: T.tap,
                    padding: 0,
                    border: 0,
                    background: T.bg,
                    color: T.muted,
                    fontFamily: 'inherit',
                    fontSize: 14,
                    textDecoration: 'underline',
                    textUnderlineOffset: 3,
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
                  The class schedule needs <Code>STREAMFIT_CHANNEL_ID</Code>: the number in your gym&apos;s link, go.streamfitness.live/channel/view/&lt;id&gt;.
                </p>
              )}
              {needsImport && (
                <button
                  type="button"
                  disabled={importing}
                  onClick={onImport}
                  style={{ ...buttonSecondary, alignSelf: 'flex-start', fontFamily: 'inherit', cursor: importing ? 'default' : 'pointer', opacity: importing ? 0.6 : 1 }}
                >
                  {importing ? 'Working…' : 'Import gym history'}
                </button>
              )}
              {importProgress && (
                <p role="status" style={{ ...muted, fontVariantNumeric: T.nums }}>
                  {importProgress}
                </p>
              )}
            </>
          ) : (
            <>
              {gym.signInOnly && (
                <p role="alert" style={{ ...alert, color: T.orangeText }}>
                  <Code>STREAMFIT_EMAIL</Code> and <Code>STREAMFIT_PASSWORD</Code> are set, but the app cannot use them: StreamFit&apos;s sign-in needs a captcha. Remove them and use the bookmark.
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
                For the class schedule, set <Code>STREAMFIT_CHANNEL_ID</Code> to the number in go.streamfitness.live/channel/view/&lt;id&gt;.
              </p>
            </>
          )}
        </Row>
        )}

        <Row title="Strava" conn={stravaConn}>
          {strava.source === 'user' && (
            <>
              <p style={state}>Connected with your Strava account</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 16px' }}>
                <a href="/api/auth/strava/signin" style={link}>
                  Connect Strava again
                </a>
                <button
                  type="button"
                  className="os-btn"
                  onClick={() => {
                    // The route takes JSON only, so another site cannot sign the user out.
                    void fetch('/api/auth/signout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).finally(() => {
                      window.location.href = '/app/os/welcome';
                    });
                  }}
                  style={{ ...buttonSecondary, fontFamily: 'inherit' }}
                >
                  Sign out
                </button>
              </div>
            </>
          )}
          {strava.source === 'plan' && <p style={state}>Using the Strava connection of your plan</p>}
          {strava.source === 'env' && (
            <p style={state}>
              Using <Code>STRAVA_REFRESH_TOKEN</Code>
            </p>
          )}
          {strava.source === null &&
            (plan ? (
              <Link href={`/app/plan/${plan.id}`} style={link}>
                Connect Strava on your plan
              </Link>
            ) : (
              <p style={muted}>
                Connect Strava on your plan. Link a plan first with <Code>OS_PLAN_ID</Code>.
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

        {isUser && (
          <Row title="Garmin recovery" conn={garminConn}>
            <GarminConnect connected={recovery.configured} today={today} lastError={recovery.lastError} onChange={() => window.location.reload()} />
            {recovery.configured && recovery.lastError && (
              <p role="alert" style={alert}>
                {recovery.lastError}
              </p>
            )}
          </Row>
        )}
        {!isUser && (
        <Row title="Garmin recovery" conn={garminConn}>
          {recovery.configured ? (
            <>
              <p style={state}>
                Using <Code>GARMIN_PERSONAL_API_KEY</Code>
              </p>
              <p style={{ ...muted, fontVariantNumeric: T.nums }}>
                {recovery.lastSyncAt ? `Last sync ${recoverySynced || '…'}` : 'Not synced yet. Select Sync at the top of the page.'}
              </p>
              {recovery.lastError && (
                <p role="alert" style={alert}>
                  {recovery.lastError}
                </p>
              )}
              {recovery.assessment?.noNightData && (
                <p style={muted}>
                  Garmin sends daytime data only. Sleep, HRV and Body Battery at wake need the watch worn at night with sleep tracking on.
                </p>
              )}
              {sourceLines.length > 0 && (
                <>
                  <p style={small}>What Garmin answered in the last sync (status, rows, key names and value types, no values):</p>
                  <ul
                    style={{
                      margin: 0,
                      padding: '10px 12px',
                      listStyle: 'none',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      background: T.subtle,
                      borderRadius: T.radiusSm,
                      color: T.text,
                      fontFamily: MONO,
                      fontSize: 12,
                      lineHeight: 1.5,
                      overflowWrap: 'anywhere',
                      fontVariantNumeric: T.nums,
                    }}
                  >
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
                <Code>GARMIN_PERSONAL_API_KEY</Code> to that key where your app is hosted, then redeploy.
              </p>
              <a href={README_RECOVERY} target="_blank" rel="noopener noreferrer" style={link}>
                Setup steps and what is read
              </a>
            </>
          )}
        </Row>
        )}

        {plan && (
          <Row title="Plan">
            <p style={muted}>
              {plan.raceName}
              {plan.weekNum >= 1 && plan.weekNum <= plan.totalWeeks ? ` · week ${plan.weekNum} of ${plan.totalWeeks}` : ''}
            </p>
            {!isUser && !plan.private && (
              <p style={muted}>
                Add this plan id to <Code>GARMIN_PLAN_IDS</Code> so the plan coach can see your gym classes.
              </p>
            )}
            <Link href={`/app/plan/${plan.id}/sync`} style={link}>
              Sync plan and re-balance the week
            </Link>
          </Row>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 20px', paddingTop: 8, borderTop: `1px solid ${T.line}` }}>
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
