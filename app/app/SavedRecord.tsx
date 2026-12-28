'use client';

import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

/**
 * Controls for records kept without an account (strength workouts, running form). A record opens
 * by its link, so this device also remembers the last one of each kind as a way back.
 */
const ID_RE = /^[a-f0-9]{12}$/;

function remember(storageKey: string, id: string): void {
  try {
    localStorage.setItem(storageKey, id);
  } catch {
    // Private mode or storage full: the link still works.
  }
}

/** Forgets the record on this device, for example after it was deleted. */
export function forgetRecord(storageKey: string): void {
  try {
    localStorage.removeItem(storageKey);
  } catch {
    // No storage: nothing to forget.
  }
}

/** Remembers the record on this device when its page opens. */
export function RememberRecord({ storageKey, id }: { storageKey: string; id: string }) {
  useEffect(() => remember(storageKey, id), [storageKey, id]);
  return null;
}

/** A link to the record this device remembers. Shows nothing when there is none. */
export function SavedRecordLink({
  storageKey,
  basePath,
  label,
  style,
}: {
  storageKey: string;
  basePath: string;
  label: string;
  style?: CSSProperties;
}) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved && ID_RE.test(saved)) setId(saved);
    } catch {
      // No storage: nothing to show.
    }
  }, [storageKey]);
  if (!id) return null;
  return (
    <Link href={`${basePath}/${id}`} style={style}>
      {label}
    </Link>
  );
}

/** Makes a new record with a POST to `apiUrl`, then opens `${basePath}/${id}${suffix}`. */
export function StartRecordButton({
  storageKey,
  apiUrl,
  basePath,
  suffix = '',
  label,
  failure,
}: {
  storageKey: string;
  apiUrl: string;
  basePath: string;
  suffix?: string;
  label: string;
  failure: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(apiUrl, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.id !== 'string') {
        setError(data.error || failure);
        setBusy(false);
        return;
      }
      remember(storageKey, data.id);
      router.push(`${basePath}/${data.id}${suffix}`);
    } catch {
      setError('Something went wrong. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
      <button
        type="button"
        onClick={start}
        disabled={busy}
        style={{
          minHeight: 50,
          padding: '0 20px',
          borderRadius: 10,
          border: 'none',
          background: 'var(--c-accent-strong)',
          color: '#fff',
          fontWeight: 600,
          fontSize: 16,
          cursor: busy ? 'default' : 'pointer',
          opacity: busy ? 0.6 : 1,
        }}
      >
        {busy ? 'Starting…' : label}
      </button>
      {error && (
        <p role="alert" style={{ margin: 0, color: 'var(--c-accent-text)', fontSize: 15 }}>
          {error}
        </p>
      )}
    </div>
  );
}
