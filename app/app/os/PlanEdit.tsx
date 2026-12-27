'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJson } from './gym-import';
import { T, buttonPrimary, buttonSecondary, card, cardTitle } from './theme';

const MAX_REQUEST = 1000;

const IDEAS: { label: string; text: string }[] = [
  { label: 'Fewer miles this week', text: 'Lower my mileage this week. Keep the long run.' },
  { label: 'Move my long run', text: 'Move my long run to [day] from now on.' },
  { label: 'I am traveling', text: 'I am traveling [dates]. Adapt my plan around it.' },
];

/** What the coach proposes, as the revise route returns it for a preview. Nothing is saved yet. */
interface Preview {
  id: string;
  coachSummary: string;
  days: { weekNum: number; day: string; before: string; after: string; notes?: string; manual?: boolean; removed?: boolean }[];
  goals: { weekNum: number; before: string; after: string }[];
  weeksBefore: number;
  weeksAfter: number;
  more: number;
  otherChanges?: boolean;
}

type Working = 'ask' | 'apply' | 'discard' | 'undo' | null;

/** The changed days of a preview, by week. */
function PreviewList({ preview }: { preview: Preview }) {
  const kept = preview.days.filter((d) => !d.removed);
  const removed = preview.days.filter((d) => d.removed);
  const weekNums = [...new Set([...kept.map((d) => d.weekNum), ...preview.goals.map((g) => g.weekNum)])].sort((x, y) => x - y);
  const sameLength = preview.weeksAfter === preview.weeksBefore;
  if (weekNums.length === 0 && removed.length === 0 && sameLength) {
    return (
      <p style={{ margin: 0, fontSize: 14 }}>
        {preview.otherChanges ? 'No miles and no week goal change. Only small text changes, such as a coach tip.' : 'Your coach proposes no change to the plan.'}
      </p>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {preview.weeksAfter !== preview.weeksBefore && (
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
          The plan goes from {preview.weeksBefore} to {preview.weeksAfter} weeks.
        </p>
      )}
      {weekNums.map((num) => {
        const goal = preview.goals.find((g) => g.weekNum === num);
        const days = kept.filter((d) => d.weekNum === num);
        return (
          <div key={num} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.muted, fontVariantNumeric: T.nums }}>
              Week {num}
              {goal && (
                <span style={{ textTransform: 'none', letterSpacing: 0 }}>
                  {' '}
                  · goal {goal.before || 'none'} <span aria-hidden="true">→</span>
                  <span className="os-sr"> changes to </span> {goal.after || 'none'}
                </span>
              )}
            </p>
            {days.length > 0 && (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {days.map((d) => (
                  <li key={d.day} style={{ fontSize: 14, overflowWrap: 'anywhere', fontVariantNumeric: T.nums }}>
                    <strong>{d.day}</strong>
                    {': '}
                    {d.before !== d.after ? (
                      <>
                        {d.before || 'no run'} <span aria-hidden="true">→</span>
                        <span className="os-sr"> changes to </span> <strong>{d.after || 'no run'}</strong>
                      </>
                    ) : (
                      <>{d.after}, new notes</>
                    )}
                    {d.manual && (
                      <span style={{ marginLeft: 8, padding: '1px 8px', borderRadius: 999, background: T.orangeTint, color: T.orangeText, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
                        you set this day
                      </span>
                    )}
                    {d.notes && <span style={{ display: 'block', color: T.muted }}>{d.notes}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {removed.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.muted }}>Removed days</p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {removed.map((d) => (
              <li key={d.day} style={{ fontSize: 14, overflowWrap: 'anywhere', fontVariantNumeric: T.nums }}>
                <strong>{d.day}</strong>: {d.before}
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview.more > 0 && <p style={{ margin: 0, fontSize: 14, color: T.muted }}>And {preview.more} more days.</p>}
    </div>
  );
}

export default function PlanEdit({
  planId,
  today,
  busy,
  onWorking,
  seed,
}: {
  /** A request from another card ("Tune your plan"). A new 'n' puts the text in the field and asks the coach. */
  seed?: { text: string; n: number };
  planId: string;
  today: string;
  busy?: boolean;
  /** Tells the page that a plan change of this form is in progress, so no other control changes the plan. */
  onWorking?: (working: boolean) => void;
}) {
  const router = useRouter();
  const [request, setRequest] = useState('');
  const [working, setWorkingState] = useState<Working>(null);
  /** The coach's answer that waits for Apply or Discard. */
  const [preview, setPreview] = useState<Preview | null>(null);
  const setWorking = (next: Working) => {
    setWorkingState(next);
    onWorking?.(next !== null);
  };
  const [error, setError] = useState('');
  const [done, setDone] = useState<'edit' | 'undo' | null>(null);
  /** The saved version made by the last change of this visit. */
  const [undoAt, setUndoAt] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const previewTitle = useRef<HTMLHeadingElement>(null);
  // The preview takes the keyboard focus when it comes, so a screen reader reads it.
  // When the preview goes (Apply, Discard, an expired preview), the focus goes back to the request field.
  const hadPreview = useRef(false);
  useEffect(() => {
    // The focus moves only when the user is not in another form (a field of "Tune your plan").
    const active = document.activeElement;
    const elsewhere = active instanceof HTMLElement && active !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && active !== field.current;
    if (preview && !elsewhere) previewTitle.current?.focus();
    else if (hadPreview.current) field.current?.focus();
    hadPreview.current = !!preview;
  }, [preview]);

  const off = !!working || !!busy;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    void ask(request);
  }

  // A request from another card: the text goes in the field, then the coach gets it, as with the button.
  const seenSeed = useRef(seed?.n ?? 0);
  useEffect(() => {
    if (!seed || seed.n === seenSeed.current) return;
    // The seed waits while the form works or while a preview waits for Apply or Discard: a new request would
    // replace that preview. It runs when the form is free again.
    if (off || preview) return;
    seenSeed.current = seed.n;
    setRequest(seed.text);
    void ask(seed.text);
    // 'ask' reads the state of this render: the effect runs for a new seed and when the form becomes free.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, off, preview]);

  async function ask(raw: string) {
    const text = raw.trim();
    if (!text || off) return;
    setError('');
    setDone(null);
    setPreview(null);
    setWorking('ask');
    try {
      const { ok, data } = await postJson<{ preview?: Preview }>(`/api/plan/${planId}/revise`, { request: text, today, preview: true });
      if (!ok || !data?.preview) setError(data?.error || 'Your coach did not answer. Try again.');
      else setPreview(data.preview);
    } catch {
      setError('Your coach did not answer. Check your connection and try again.');
    }
    setWorking(null);
  }

  /** Saves the preview as the plan. */
  async function apply() {
    if (!preview || off) return;
    setError('');
    setWorking('apply');
    try {
      const { ok, status, data } = await postJson<{ undoAt?: string }>(`/api/plan/${planId}/revise`, { apply: preview.id });
      if (!ok) {
        setError(data?.error || 'The plan did not change. Try again.');
        // 409 and 410: this preview cannot be saved any more. The page reads the plan again: it can have changed.
        if (status === 409 || status === 410) {
          setPreview(null);
          router.refresh();
        }
      } else {
        setPreview(null);
        setRequest('');
        setDone('edit');
        setUndoAt(data?.undoAt ?? null);
        router.refresh();
      }
    } catch {
      // The save can be done although the answer did not come.
      setError('The answer did not arrive. Look at the week above before you try again.');
      router.refresh();
    }
    setWorking(null);
  }

  /** Drops the preview. The plan stays as it is and the request text stays in the field. */
  async function discard() {
    if (!preview || off) return;
    setError('');
    setWorking('discard');
    // The preview on the server expires by itself, so a failed call does not matter.
    await postJson(`/api/plan/${planId}/revise`, { discard: preview.id }).catch(() => null);
    setPreview(null);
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
        <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>Tell your coach what to change. You see the change first, and the plan changes only after you apply it. Weeks that are over stay as they are.</p>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {IDEAS.map((idea) => (
          <button
            key={idea.label}
            type="button"
            className="os-btn"
            disabled={off || !!preview}
            onClick={() => {
              setRequest((prev) => (prev.trim() ? `${prev.trim()}\n${idea.text}` : idea.text).slice(0, MAX_REQUEST));
              field.current?.focus();
            }}
            style={{ ...buttonSecondary, minHeight: 36, padding: '0 12px', fontSize: 13, opacity: off || preview ? 0.6 : 1 }}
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
          disabled={!!working || !!preview}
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
          <button type="submit" className="os-btn" disabled={off || !!preview || !request.trim()} style={{ ...buttonPrimary, opacity: off || !!preview || !request.trim() ? 0.6 : 1 }}>
            {working === 'ask' ? 'Asking your coach…' : 'Ask my coach'}
          </button>
          {undoAt && !preview && (
            <button type="button" className="os-btn" disabled={off} onClick={() => void undo()} style={{ ...buttonSecondary, opacity: off ? 0.6 : 1 }}>
              {working === 'undo' ? 'Undoing…' : 'Undo this change'}
            </button>
          )}
        </div>
      </form>
      {working === 'ask' && (
        <p role="status" style={{ margin: 0, color: T.muted, fontSize: 14 }}>
          Your coach is working on the change. This can take a minute or two. Nothing changes until you say yes.
        </p>
      )}
      {preview && (
        <div
          role="group"
          aria-labelledby="os-plan-preview-title"
          style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 14, borderRadius: T.radiusSm, border: `1px solid ${T.orange}`, background: T.bg }}
        >
          <h3 id="os-plan-preview-title" tabIndex={-1} ref={previewTitle} style={{ margin: 0, fontSize: 16, fontWeight: 700, outline: 'none' }}>
            Your coach proposes this change
          </h3>
          {preview.coachSummary && <p style={{ margin: 0, fontSize: 14, overflowWrap: 'anywhere' }}>{preview.coachSummary}</p>}
          <PreviewList preview={preview} />
          <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>Your plan is not changed yet.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button type="button" className="os-btn" disabled={off} onClick={() => void apply()} style={{ ...buttonPrimary, opacity: off ? 0.6 : 1 }}>
              {working === 'apply' ? 'Saving…' : 'Apply the change'}
            </button>
            <button type="button" className="os-btn" disabled={off} onClick={() => void discard()} style={{ ...buttonSecondary, opacity: off ? 0.6 : 1 }}>
              Discard
            </button>
          </div>
        </div>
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
