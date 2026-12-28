'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function RevisionForm({ planId, hasWeeksData }: { planId: string; hasWeeksData: boolean }) {
  const router = useRouter();
  const [request, setRequest] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = request.trim();
    if (!text) return;
    setError('');
    setLoading(true);
    try {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const res = await fetch(`/api/plan/${planId}/revise`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The server locks every week that ended before this date.
        body: JSON.stringify({ request: text, today }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Revision failed');
        setLoading(false);
        return;
      }
      setRequest('');
      router.refresh();
    } catch {
      setError('Something went wrong');
    }
    setLoading(false);
  };

  if (!hasWeeksData) return null;

  return (
    <section
      style={{
        maxWidth: 720,
        margin: '0 auto',
        padding: '3rem 1.5rem',
        background: 'var(--c-card)',
        borderTop: '1px solid var(--c-line)',
      }}
    >
      <p style={{ fontSize: '0.7rem', letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--c-accent-text)', marginBottom: '0.5rem' }}>
        Ask for revisions
      </p>
      <p style={{ color: 'var(--c-muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
        Describe what you’d like to change (e.g. less mileage, more trail focus, different long-run day). The coach will update your plan.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        {[
          { label: 'Nutrition & fueling for long runs', text: 'Add advice about nutrition and fueling to each of my long runs.' },
          { label: 'Weekly mantras', text: 'Add weekly mantras to help me through my training.' },
          { label: 'Traveling — adapt my plan', text: 'I am traveling the week of [date range] — can you adapt my plan?' },
        ].map(({ label, text }) => (
          <button
            key={label}
            type="button"
            onClick={() => setRequest((prev) => (prev ? `${prev}\n\n${text}` : text))}
            style={{
              padding: '8px 12px',
              background: 'var(--c-line)',
              border: '1px solid var(--c-line-strong)',
              borderRadius: 6,
              color: 'var(--c-muted)',
              fontSize: '0.8rem',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={submit}>
        <textarea
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          placeholder="e.g. I’d like to keep weekly mileage under 35 and add a midweek medium-long run."
          rows={3}
          required
          style={{
            width: '100%',
            padding: '12px 16px',
            background: 'var(--c-bg)',
            border: '1px solid var(--c-line-field)',
            borderRadius: 8,
            color: 'var(--c-text)',
            fontSize: 16,
            marginBottom: 12,
            resize: 'vertical',
          }}
        />
        {error && <p style={{ color: 'var(--c-accent-text)', fontSize: '0.85rem', marginBottom: 12 }}>{error}</p>}
        <button
          type="submit"
          disabled={loading}
          style={{
            padding: '12px 20px',
            background: 'var(--c-accent-strong)',
            border: 'none',
            borderRadius: 8,
            color: '#fff',
            fontWeight: 600,
            cursor: loading ? 'not-allowed' : 'pointer',
            fontSize: '0.9rem',
          }}
        >
          {loading ? 'Updating plan…' : 'Request revision'}
        </button>
      </form>
    </section>
  );
}
