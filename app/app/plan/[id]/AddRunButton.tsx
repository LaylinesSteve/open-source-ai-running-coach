'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function AddRunButton({ planId }: { planId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [miles, setMiles] = useState('');
  const [minutes, setMinutes] = useState('');
  const [intensity, setIntensity] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const distanceMi = parseFloat(miles);
    if (!date || !Number.isFinite(distanceMi) || distanceMi <= 0) {
      setError('Please enter date and mileage.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const movingTimeSec = minutes.trim() ? Math.round(parseFloat(minutes) * 60) : undefined;
      const perceivedIntensity = intensity.trim() ? Math.min(10, Math.max(1, Math.round(parseFloat(intensity)))) : undefined;
      const res = await fetch(`/api/plan/${planId}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: date.slice(0, 10),
          distanceMi,
          movingTimeSec,
          perceivedIntensity,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Failed to add run');
        setLoading(false);
        return;
      }
      setOpen(false);
      setDate('');
      setMiles('');
      setMinutes('');
      setIntensity('');
      await fetch(`/api/plan/${planId}/adapt`, { method: 'POST' }).catch(() => {});
      router.refresh();
    } catch {
      setError('Something went wrong');
    }
    setLoading(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          display: 'inline-block',
          padding: '12px 20px',
          background: 'var(--c-line)',
          border: '1px solid var(--c-line-strong)',
          color: 'var(--c-text)',
          fontWeight: 600,
          borderRadius: 8,
          fontSize: '0.9rem',
          cursor: 'pointer',
        }}
      >
        Manually Add Run
      </button>
      {open && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'var(--c-scrim)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 50,
            padding: 16,
          }}
          onClick={() => !loading && setOpen(false)}
        >
          <div
            style={{
              background: 'var(--c-card)',
              border: '1px solid var(--c-line)',
              borderRadius: 12,
              padding: '1.5rem',
              maxWidth: 400,
              width: '100%',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ fontSize: '1.1rem', marginBottom: '1rem' }}>Manually Add Run</h3>
            <form onSubmit={submit}>
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--c-muted)', marginBottom: 4 }}>Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  background: 'var(--c-bg)',
                  border: '1px solid var(--c-line-field)',
                  borderRadius: 6,
                  color: 'var(--c-text)',
                  marginBottom: 12,
                }}
              />
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--c-muted)', marginBottom: 4 }}>Mileage</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={miles}
                onChange={(e) => setMiles(e.target.value)}
                placeholder="e.g. 5.2"
                required
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  background: 'var(--c-bg)',
                  border: '1px solid var(--c-line-field)',
                  borderRadius: 6,
                  color: 'var(--c-text)',
                  marginBottom: 12,
                }}
              />
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--c-muted)', marginBottom: 4 }}>Time (minutes, optional)</label>
              <input
                type="number"
                step="1"
                min="0"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                placeholder="e.g. 45"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  background: 'var(--c-bg)',
                  border: '1px solid var(--c-line-field)',
                  borderRadius: 6,
                  color: 'var(--c-text)',
                  marginBottom: 12,
                }}
              />
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--c-muted)', marginBottom: 4 }}>Perceived intensity (1–10, optional)</label>
              <select
                value={intensity}
                onChange={(e) => setIntensity(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  background: 'var(--c-bg)',
                  border: '1px solid var(--c-line-field)',
                  borderRadius: 6,
                  color: 'var(--c-text)',
                  marginBottom: 12,
                }}
              >
                <option value="">—</option>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
              {error && <p style={{ color: 'var(--c-accent-text)', fontSize: '0.85rem', marginBottom: 12 }}>{error}</p>}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => !loading && setOpen(false)}
                  style={{
                    padding: '10px 16px',
                    background: 'transparent',
                    border: '1px solid var(--c-line-strong)',
                    borderRadius: 6,
                    color: 'var(--c-muted)',
                    cursor: 'pointer',
                    fontSize: '0.9rem',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    padding: '10px 16px',
                    background: 'var(--c-accent-strong)',
                    border: 'none',
                    borderRadius: 6,
                    color: '#fff',
                    fontWeight: 600,
                    cursor: loading ? 'not-allowed' : 'pointer',
                    fontSize: '0.9rem',
                  }}
                >
                  {loading ? 'Adding…' : 'Manually Add Run'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
