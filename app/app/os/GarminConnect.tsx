'use client';

import { useState, type CSSProperties, type FormEvent } from 'react';
import { T, buttonPrimary, buttonSecondary } from './theme';

const GARMIN_KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken';

/**
 * The watch connection of a signed-in user: the same connection as the owner's, with the user's own key.
 * The user makes a personal API key in Garmin Connect and pastes it here. The key goes to the server one time,
 * where it is tested, sealed and stored. It never comes back to the browser.
 */
export default function GarminConnect({
  connected,
  today,
  onChange,
  lastError,
}: {
  connected: boolean;
  today: string;
  onChange: () => void;
  /** The error of the last sync, from the server. */
  lastError?: string;
}) {
  /** The key form shows in the connected view too, to replace a key that ended at Garmin. */
  const [replacing, setReplacing] = useState(false);
  /** Disconnect asks one time before it removes the stored days. */
  const [confirming, setConfirming] = useState(false);
  // Garmin refused the stored key: the user makes a new key.
  const keyEnded = !!lastError && /Garmin token request failed \(40[13]\)|cannot be read/.test(lastError);
  const [key, setKey] = useState('');
  const [working, setWorking] = useState<'connect' | 'disconnect' | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function connect(e: FormEvent) {
    e.preventDefault();
    const value = key.trim();
    if (!value || working) return;
    setError('');
    setDone('');
    setWorking('connect');
    try {
      const res = await fetch('/api/os/garmin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: value }) });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) setError(data?.error || 'The watch did not connect. Try again.');
      else {
        setKey('');
        setDone('Connected. Reading your sleep and recovery…');
        // The first read of the watch data. A failure here shows in Connections, with a Sync to try again.
        await fetch('/api/os/recovery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ today }) }).catch(() => null);
        setDone('Connected.');
        setReplacing(false);
        onChange();
      }
    } catch {
      setError('The watch did not connect. Check your connection and try again.');
    }
    setWorking(null);
  }

  async function disconnect() {
    if (working) return;
    setError('');
    setDone('');
    setWorking('disconnect');
    try {
      const res = await fetch('/api/os/garmin', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!res.ok) setError('The watch did not disconnect. Try again.');
      else onChange();
    } catch {
      setError('The watch did not disconnect. Check your connection and try again.');
    }
    setWorking(null);
  }

  if (connected && !replacing) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <p style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Connected with your Garmin key</p>
        {keyEnded ? (
          <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
            Your Garmin key is not valid any more. Make a new key in Garmin Connect and replace it here.
          </p>
        ) : (
          <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>Today&apos;s notes use your HRV, sleep, Body Battery and resting heart rate.</p>
        )}
        {confirming ? (
          <div role="group" aria-label="Disconnect Garmin?" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p style={{ margin: 0, fontSize: 14 }}>This removes your key and your stored recovery days from this app. Disconnect?</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="os-btn" disabled={!!working} onClick={() => void disconnect()} style={{ ...buttonSecondary, fontFamily: 'inherit', opacity: working ? 0.6 : 1 }}>
                {working === 'disconnect' ? 'Disconnecting…' : 'Yes, disconnect'}
              </button>
              <button type="button" className="os-btn" disabled={!!working} onClick={() => setConfirming(false)} style={{ ...buttonSecondary, fontFamily: 'inherit' }}>
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="os-btn" onClick={() => setReplacing(true)} style={{ ...buttonSecondary, fontFamily: 'inherit' }}>
              Replace key
            </button>
            <button type="button" className="os-btn" onClick={() => setConfirming(true)} style={{ ...buttonSecondary, fontFamily: 'inherit' }}>
              Disconnect Garmin
            </button>
          </div>
        )}
        {error && (
          <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={connect} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14, color: T.text, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <li>
          Open{' '}
          <a href={GARMIN_KEY_PAGE} target="_blank" rel="noopener noreferrer" style={{ color: T.orangeText, fontWeight: 600 }}>
            Garmin Connect, Personal API tokens
          </a>{' '}
          and sign in.
        </li>
        <li>Make a new key and copy it.</li>
        <li>Paste the key here.</li>
      </ol>
      <label htmlFor="os-garmin-key" style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.06em', color: T.muted }}>
        YOUR GARMIN KEY
      </label>
      {/* Not a password field: the browser must not offer to save the key as the password of this site. The dots come from CSS. */}
      <input
        id="os-garmin-key"
        type="text"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        data-1p-ignore
        data-lpignore="true"
        data-bwignore
        data-form-type="other"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        style={{ minHeight: T.tap, padding: '0 12px', borderRadius: T.radiusSm, border: `1px solid ${T.lineField}`, background: T.bg, color: T.text, fontSize: 16, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box', WebkitTextSecurity: 'disc' } as CSSProperties}
      />
      <p style={{ margin: 0, color: T.muted, fontSize: 13 }}>
        The key reads your data only. It is stored encrypted, and it is not shown again. Your sleep and recovery values go to the AI coach with your training,
        so the notes can use them. You can disconnect at any time.
      </p>
      {error && (
        <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
          {error}
        </p>
      )}
      {/* Always in the page, so a screen reader hears the text when it comes. */}
      <p role="status" style={{ margin: 0, color: T.greenText, fontSize: 14, fontWeight: 600, minHeight: done ? undefined : 0 }}>
        {done}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="submit" className="os-btn" disabled={!!working || !key.trim()} style={{ ...buttonPrimary, fontFamily: 'inherit', opacity: working || !key.trim() ? 0.6 : 1 }}>
          {working === 'connect' ? 'Connecting…' : connected ? 'Replace key' : 'Connect Garmin'}
        </button>
        {connected && (
          <button type="button" className="os-btn" disabled={!!working} onClick={() => setReplacing(false)} style={{ ...buttonSecondary, fontFamily: 'inherit' }}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
