'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { parseGymFragment, parseGymTokenInput } from '@/lib/gym';
import { GYM_TOKEN_CHANNEL, type GymTokenRequest, type GymTokenResponse } from '@/lib/os-types';
import ConnectBookmark from '../ConnectBookmark';
import { postJson, runGymImport } from '../gym-import';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const REJECTED_TEXT = 'StreamFit did not accept this token. Sign in on the StreamFit site again, then click the bookmark again.';
const SHAPE_TEXT = 'The token values do not have the correct shape.';

const card: CSSProperties = { background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem', display: 'flex', flexDirection: 'column', gap: 12 };
const muted: CSSProperties = { margin: 0, color: '#a3a3a3', fontSize: '0.9rem' };
const small: CSSProperties = { margin: 0, color: '#737373', fontSize: '0.82rem' };
const alert: CSSProperties = { margin: 0, color: '#f87171', fontSize: '0.9rem' };
const label: CSSProperties = { color: '#a3a3a3', fontSize: '0.85rem' };
const input: CSSProperties = { padding: '0.7rem', borderRadius: 8, border: '1px solid #262626', background: '#0a0a0a', color: '#f5f5f5', fontSize: '1rem', minWidth: 0 };
const primary: CSSProperties = { alignSelf: 'flex-start', minHeight: 44, padding: '0 20px', borderRadius: 8, border: 'none', background: '#e85d04', color: '#fff', fontWeight: 600, fontSize: '0.95rem', cursor: 'pointer' };
const secondary: CSSProperties = { alignSelf: 'flex-start', minHeight: 44, padding: '0 18px', borderRadius: 8, border: '1px solid #525252', background: 'transparent', color: '#f5f5f5', fontSize: '0.92rem', fontWeight: 600, cursor: 'pointer' };
const home: CSSProperties = { alignSelf: 'flex-start', padding: '10px 18px', background: '#262626', color: '#f5f5f5', borderRadius: 8, fontSize: '0.9rem', textDecoration: 'none', fontWeight: 500 };

type Step =
  /** Before the page has read the address. */
  | { name: 'start' }
  /** No token values: the instructions and the form. `error` is the reason of a failed attempt. */
  | { name: 'form'; error?: string }
  /** Token values came in the address. The page sends nothing before the owner confirms the account. */
  | { name: 'confirm' }
  | { name: 'working' }
  /** The app's passkey is necessary. The token values stay in memory. */
  | { name: 'unlock' }
  /** An error that a new attempt can pass (network, StreamFit busy, limit). */
  | { name: 'error'; text: string }
  | { name: 'done'; expiresAt?: string };

/** The day of the browser as YYYY-MM-DD, for the gym sync. */
function localToday(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Tell an open /app/os tab that the stored token changed. The message has no token value. */
function announce() {
  try {
    const channel = new BroadcastChannel(GYM_TOKEN_CHANNEL);
    channel.postMessage('changed');
    channel.close();
  } catch {
    // An old browser has no BroadcastChannel. The other tab shows the change after a reload.
  }
}

export default function ConnectClient() {
  const [step, setStepState] = useState<Step>({ name: 'start' });
  // The uid of the values on the page: the StreamFit account that they belong to. It is not a secret.
  const [account, setAccount] = useState('');
  // true: the values came in the address (the bookmark), not from the form.
  const [fromAddress, setFromAddress] = useState(false);
  const [fields, setFields] = useState({ accessToken: '', client: '', uid: '' });
  const [passkey, setPasskey] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importDone, setImportDone] = useState(false);
  const [progress, setProgress] = useState('');
  // The page keeps the token values in memory only: it writes no localStorage and no cookie.
  const held = useRef<GymTokenRequest | null>(null);
  const started = useRef(false);
  const alive = useRef(true);
  // The step that the page shows now, for the fragment handler.
  const stepName = useRef<Step['name']>('start');

  const setStep = useCallback((next: Step) => {
    stepName.current = next.name;
    setStepState(next);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const runImport = useCallback(async () => {
    setImporting(true);
    setProgress('Starting the gym import…');
    const result = await runGymImport(localToday(), setProgress, () => alive.current);
    if (!result) return;
    setProgress(result.message);
    setImportDone(result.done);
    setImporting(false);
    announce();
  }, []);

  /** Send the values in memory to the app. The app checks them with StreamFit, then stores them encrypted. */
  const send = useCallback(async () => {
    const tokens = held.current;
    if (!tokens) {
      setStep({ name: 'form' });
      return;
    }
    setStep({ name: 'working' });
    try {
      const { status, ok, data } = await postJson<GymTokenResponse>('/api/os/gym/token', tokens);
      if (!alive.current) return;
      if (ok && data?.ok) {
        held.current = null;
        setFields({ accessToken: '', client: '', uid: '' });
        setStep({ name: 'done', expiresAt: data.tokenExpiresAt });
        announce();
        void runImport();
      } else if (status === 401) {
        // Not signed in to the app. The passkey form keeps this page open, so the values are not lost.
        setStep({ name: 'unlock' });
      } else if (data?.code === 'token_rejected' || data?.code === 'bad_request') {
        // These values cannot pass, so they are not kept.
        held.current = null;
        setStep({ name: 'form', error: data.code === 'token_rejected' ? REJECTED_TEXT : data.error || SHAPE_TEXT });
      } else {
        setStep({ name: 'error', text: data?.error || 'The token was not stored. Try again.' });
      }
    } catch {
      if (alive.current) setStep({ name: 'error', text: 'The app did not answer. Check your connection and try again.' });
    }
  }, [runImport, setStep]);

  // On mount, and when the fragment changes in the open page: read the token values from the URL fragment,
  // then remove the fragment from the address.
  // The values are NOT sent here. A link on another site can open this page with the token of another account.
  // So the page shows the account, and the owner starts the request with the button.
  useEffect(() => {
    const take = (first: boolean) => {
      const hash = window.location.hash;
      if (hash) {
        const clean = window.location.pathname + window.location.search;
        // At once, so the values do not stay in the address bar. The history state of the router stays.
        // The browser can still keep the opened address in its history list: a page cannot remove that record.
        window.history.replaceState(window.history.state, '', clean);
        // Then one more time after the router is ready: this call tells the router the address without the fragment,
        // so a later router update does not write the fragment back.
        queueMicrotask(() => window.history.replaceState(null, '', clean));
      }
      const tokens = parseGymFragment(hash);
      // A page that opened this tab can change the fragment later. New values are read only while the page
      // shows the instructions, so they cannot change the account under a button or under a request.
      const idle = stepName.current === 'start' || stepName.current === 'form';
      if (!idle) return;
      if (!tokens) {
        // With no values, the first call shows the instructions and the form.
        if (first) setStep({ name: 'form' });
        return;
      }
      // The same shape rules as the server. Values that cannot pass are not shown and not kept.
      if (!parseGymTokenInput(tokens)) {
        setStep({ name: 'form', error: SHAPE_TEXT });
        return;
      }
      held.current = tokens;
      setAccount(tokens.uid);
      setFromAddress(true);
      setStep({ name: 'confirm' });
    };
    const onHashChange = () => take(false);
    window.addEventListener('hashchange', onHashChange);
    // The ref makes the first read run one time.
    if (!started.current) {
      started.current = true;
      take(true);
    }
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [setStep]);

  /** The owner does not know the account: drop the values. */
  function cancel() {
    held.current = null;
    setAccount('');
    setFromAddress(false);
    setStep({ name: 'form' });
  }

  async function unlock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (unlocking) return;
    setUnlocking(true);
    setUnlockError('');
    try {
      const { status, ok } = await postJson<{ ok: true }>('/api/auth/passkey', { passkey });
      if (!alive.current) return;
      if (ok) {
        setPasskey('');
        setUnlocking(false);
        void send();
        return;
      }
      setUnlockError(status === 401 ? 'That passkey is not right.' : status === 429 ? 'Too many attempts. Wait 15 minutes and try again.' : 'Could not sign in. Try again.');
    } catch {
      if (alive.current) setUnlockError('Could not sign in. Check your connection and try again.');
    }
    if (alive.current) setUnlocking(false);
  }

  function submitFields(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // The owner typed these values and pressed Connect, so no second question is necessary.
    held.current = { accessToken: fields.accessToken.trim(), client: fields.client.trim(), uid: fields.uid.trim() };
    setAccount(held.current.uid);
    setFromAddress(false);
    void send();
  }

  const validUntil =
    step.name === 'done' && step.expiresAt && Number.isFinite(Date.parse(step.expiresAt))
      ? new Date(step.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      : '';

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', color: '#f5f5f5' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '1rem 1rem 2rem', display: 'flex', flexDirection: 'column', gap: 16, lineHeight: 1.5 }}>
        {/* A full page load, so /app/os reads the stored token again. */}
        <a href="/app/os" style={home}>
          ← Fitness OS
        </a>
        <h1 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 40, lineHeight: 1, letterSpacing: '0.03em', fontWeight: 400 }}>CONNECT STREAMFIT</h1>

        {(step.name === 'start' || step.name === 'working') && (
          <section style={card}>
            <p role="status" style={muted}>
              {step.name === 'working' ? 'Checking the token with StreamFit…' : 'Working…'}
            </p>
          </section>
        )}

        {step.name === 'confirm' && (
          <section style={card}>
            <p style={muted}>This page got a token for this StreamFit account:</p>
            <p style={{ margin: 0, fontWeight: 700, overflowWrap: 'anywhere' }}>{account}</p>
            <p style={small}>
              Continue only if this is your account and you clicked the bookmark yourself. The app stores nothing until you select the button. If you did not click the bookmark, close this tab.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" onClick={() => void send()} style={primary}>
                Connect this account
              </button>
              <button type="button" onClick={cancel} style={secondary}>
                Not my account
              </button>
            </div>
          </section>
        )}

        {step.name === 'done' && (
          <section style={card}>
            <p role="status" style={{ margin: 0, color: '#22c55e', fontVariantNumeric: 'lining-nums tabular-nums' }}>
              StreamFit is connected. {validUntil ? `Token valid until ${validUntil}.` : 'StreamFit gave no end date for the token.'}
            </p>
            <p style={small}>The app stores the token encrypted. Do not log out of StreamFit in that browser: a logout ends the token.</p>
            {fromAddress && (
              <p style={small}>
                The address that the bookmark opened had the token, and the history of this browser can keep that address. If other people use this browser, or it syncs its history, delete the
                entry of this page from the history.
              </p>
            )}
            {progress && (
              <p role="status" style={{ ...muted, fontVariantNumeric: 'lining-nums tabular-nums' }}>
                {progress}
              </p>
            )}
            {!importing && !importDone && (
              <button type="button" onClick={() => void runImport()} style={secondary}>
                Import gym history
              </button>
            )}
            <a href="/app/os" style={{ ...primary, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
              Open Fitness OS
            </a>
            {importing && <p style={small}>You can open Fitness OS now. The import saves its progress, and the Import gym history button there continues it.</p>}
          </section>
        )}

        {step.name === 'unlock' && (
          <section style={card}>
            <p style={muted}>This page is private. Enter the passkey of your app to store the token. The token values stay on this page until then.</p>
            {account && (
              <p style={{ ...small, overflowWrap: 'anywhere' }}>
                StreamFit account: <strong style={{ color: '#f5f5f5' }}>{account}</strong>
              </p>
            )}
            <form onSubmit={unlock} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label htmlFor="connect-passkey" style={label}>
                Passkey
              </label>
              <input id="connect-passkey" type="password" autoComplete="current-password" required value={passkey} onChange={(e) => setPasskey(e.target.value)} style={input} />
              {unlockError && (
                <p role="alert" style={alert}>
                  {unlockError}
                </p>
              )}
              <button type="submit" disabled={unlocking} style={{ ...primary, opacity: unlocking ? 0.6 : 1, cursor: unlocking ? 'default' : 'pointer' }}>
                {unlocking ? 'Checking…' : 'Continue'}
              </button>
            </form>
          </section>
        )}

        {step.name === 'error' && (
          <section style={card}>
            <p role="alert" style={alert}>
              {step.text}
            </p>
            <p style={small}>The token values are still on this page.</p>
            <button type="button" onClick={() => void send()} style={primary}>
              Try again
            </button>
          </section>
        )}

        {step.name === 'form' && (
          <>
            {step.error && (
              <p role="alert" style={alert}>
                {step.error}
              </p>
            )}
            <section style={card}>
              <h2 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>With the bookmark</h2>
              <ol style={{ ...muted, paddingLeft: '1.2rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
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
                <li>On the StreamFit site, click the bookmark. This page opens again and shows your StreamFit account. Select Connect this account.</li>
              </ol>
              <p style={small}>
                The bookmark gives the token of your StreamFit sign-in to this app only. The app cannot sign in with your email and PIN: StreamFit&apos;s sign-in needs a captcha.
              </p>
            </section>
            <section style={card}>
              <h2 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>By hand</h2>
              <p style={muted}>
                On the StreamFit site, open DevTools &gt; Application &gt; Local Storage &gt; <code style={{ color: '#f5f5f5', fontSize: '0.85em' }}>https://go.streamfitness.live</code>. Copy the three values.
              </p>
              <form onSubmit={submitFields} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(
                  [
                    ['accessToken', 'access-token'],
                    ['client', 'client'],
                    ['uid', 'uid'],
                  ] as const
                ).map(([key, name]) => (
                  <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <label htmlFor={`connect-${key}`} style={label}>
                      <code>{name}</code>
                    </label>
                    <input
                      id={`connect-${key}`}
                      type="text"
                      required
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      maxLength={200}
                      value={fields[key]}
                      onChange={(e) => setFields((prev) => ({ ...prev, [key]: e.target.value }))}
                      style={input}
                    />
                  </div>
                ))}
                <button type="submit" style={primary}>
                  Connect
                </button>
              </form>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
