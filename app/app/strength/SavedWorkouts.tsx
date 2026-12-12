'use client';

import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

/**
 * Controls for strength workouts kept without a running plan. A record has no
 * account, so this device remembers the last one, as a way back besides the link.
 */
const RECORD_KEY = 'strength-record';
const ID_RE = /^[a-f0-9]{12}$/;

function remember(id: string): void {
  try {
    localStorage.setItem(RECORD_KEY, id);
  } catch {
    // Private mode or storage full: the link still works.
  }
}

/** Remembers the record on this device when its page opens. */
export function RememberWorkouts({ id }: { id: string }) {
  useEffect(() => remember(id), [id]);
  return null;
}

/** A link to the workouts this device remembers. Shows nothing when there are none. */
export function SavedWorkoutsLink({ style }: { style?: CSSProperties }) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(RECORD_KEY);
      if (saved && ID_RE.test(saved)) setId(saved);
    } catch {
      // No storage: nothing to show.
    }
  }, []);
  if (!id) return null;
  return (
    <Link href={`/app/strength/${id}`} style={style}>
      Open my saved workouts
    </Link>
  );
}

/** Makes a new record and opens the workout builder in it. */
export function StartWorkoutsButton({ label = 'Start building' }: { label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/strength', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.id !== 'string') {
        setError(data.error || 'Could not start a workout page. Try again.');
        setBusy(false);
        return;
      }
      remember(data.id);
      router.push(`/app/strength/${data.id}/edit`);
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
          background: '#e85d04',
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
        <p role="alert" style={{ margin: 0, color: '#e85d04', fontSize: 15 }}>
          {error}
        </p>
      )}
    </div>
  );
}
