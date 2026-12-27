'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJson } from './gym-import';
import { T, buttonPrimary, buttonSecondary, card, cardTitle } from './theme';

const MAX_REQUEST = 1000;

const IDEAS: { label: string; text: string }[] = [
  { label: 'Fewer miles this week', text: 'Lower my mileage this week. Keep the long run.' },
  { label: 'Move my long run', text: 'Move my long run to [day] from now on.' },
  { label: 'I am traveling', text: 'I am traveling [dates]. Adapt my plan around it.' },
];

interface VersionsResponse {
  versions?: { at: string; reason: string }[];
}

/**
 * The plan's "ask for a change" form on the Plan tab. It uses the plan's own revise route, so the result is the
 * same as on the full plan page. The weeks before the change are saved by that route; Undo puts them back.
 */
export default function PlanEdit({
  planId,
  today,
  busy,
  onWorking,
}: {
  planId: string;
  today: string;
  busy?: boolean;
  /** Tells the page that a plan change of this form is in progress, so no other control changes the plan. */
  onWorking?: (working: boolean) => void;
}) {
  const router = useRouter();
  const [request, setRequest] = useState('');
  const [working, setWorkingState] = useState<'edit' | 'undo' | null>(null);
  const setWorking = (next: 'edit' | 'undo' | null) => {
    setWorkingState(next);
    onWorking?.(next !== null);
  };
  const [error, setError] = useState('');
  const [done, setDone] = useState<'edit' | 'undo' | null>(null);
  /** The saved version made by the last change of this visit. */
  const [undoAt, setUndoAt] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  const off = !!working || !!busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = request.trim();
    if (!text || off) return;
    setError('');
    setDone(null);
    setWorking('edit');
    try {
      const { ok, data } = await postJson<{ ok?: boolean }>(`/api/plan/${planId}/revise`, { request: text, today });
      if (!ok) {
        setError(data?.error || 'The plan did not change. Try again.');
      } else {
        setRequest('');
        setDone('edit');
        // The route saved the weeks as they were. Its newest saved version is the one to put back.
        const res = await fetch(`/api/plan/${planId}/weeks`, { cache: 'no-store' }).catch(() => null);
        const saved = res?.ok ? ((await res.json().catch(() => null)) as VersionsResponse | null) : null;
        setUndoAt(saved?.versions?.at(-1)?.at ?? null);
        router.refresh();
      }
    } catch {
      setError('The plan did not change. Check your connection and try again.');
    }
    setWorking(null);
  }

  async function undo() {
    if (!undoAt || off) return;
    setError('');
    setWorking('undo');
    try {
      const res = await fetch(`/api/plan/${planId}/weeks`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restoreAt: undoAt, onlyIfNewest: true }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(data?.error || 'Undo did not work. Open the full plan to restore a version.');
        // 409: the plan changed after this change, so this Undo is over.
        if (res.status === 409) setUndoAt(null);
      } else {
        setUndoAt(null);
        setDone('undo');
        router.refresh();
      }
    } catch {
      setError('Undo did not work. Check your connection and try again.');
    }
    setWorking(null);
  }

  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>CHANGE YOUR PLAN</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>Tell your coach what to change. Weeks that are over stay as they are.</p>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {IDEAS.map((idea) => (
          <button
            key={idea.label}
            type="button"
            className="os-btn"
            disabled={off}
            onClick={() => {
              setRequest((prev) => (prev.trim() ? `${prev.trim()}\n${idea.text}` : idea.text).slice(0, MAX_REQUEST));
              field.current?.focus();
            }}
            style={{ ...buttonSecondary, minHeight: 36, padding: '0 12px', fontSize: 13, opacity: off ? 0.6 : 1 }}
          >
            {idea.label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <label htmlFor="os-plan-edit" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
          What to change in your plan
        </label>
        <textarea
          id="os-plan-edit"
          ref={field}
          rows={3}
          maxLength={MAX_REQUEST}
          value={request}
          disabled={!!working}
          placeholder="For example: keep me under 30 miles a week and move speed work to Wednesday"
          onChange={(e) => setRequest(e.target.value)}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '10px 12px',
            borderRadius: T.radiusSm,
            border: `1px solid ${T.lineField}`,
            background: T.bg,
            color: T.text,
            // 16 px keeps iOS from zooming in on focus.
            fontSize: 16,
            lineHeight: 1.4,
            resize: 'vertical',
          }}
        />
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <button type="submit" className="os-btn" disabled={off || !request.trim()} style={{ ...buttonPrimary, opacity: off || !request.trim() ? 0.6 : 1 }}>
            {working === 'edit' ? 'Updating…' : 'Update my plan'}
          </button>
          {undoAt && (
            <button type="button" className="os-btn" disabled={off} onClick={() => void undo()} style={{ ...buttonSecondary, opacity: off ? 0.6 : 1 }}>
              {working === 'undo' ? 'Undoing…' : 'Undo this change'}
            </button>
          )}
        </div>
      </form>
      {working === 'edit' && (
        <p role="status" style={{ margin: 0, color: T.muted, fontSize: 14 }}>
          Your coach is rewriting the plan. This can take a minute or two.
        </p>
      )}
      {!working && done && !error && (
        <p role="status" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.greenTint, color: T.text, fontSize: 14 }}>
          {done === 'edit' ? 'Plan updated. The week above shows the new plan.' : 'Change undone. Your plan is back as it was.'}
        </p>
      )}
      {error && (
        <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14, overflowWrap: 'anywhere' }}>
          {error}
        </p>
      )}
    </section>
  );
}
