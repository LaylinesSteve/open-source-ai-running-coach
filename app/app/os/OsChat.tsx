'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { OS_VIEW, type OsChatMessage, type OsChatResponse } from '@/lib/os-types';
import { T, buttonPrimary, card, cardTitle } from './theme';

const PRESETS = ['Sum up my week', 'How do I fit my long run around class?', 'Should I run before or after class today?'];

/** 'active': the Coach tab is the open tab. A hidden list has no height, so it cannot scroll before that. */
export default function OsChat({ initial, today, active = true }: { initial: OsChatMessage[]; today: string; active?: boolean }) {
  const [seen, setSeen] = useState(initial);
  const [thread, setThread] = useState(initial);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  // The server copy is the saved thread, so a new snapshot replaces the local one.
  if (seen !== initial) {
    setSeen(initial);
    if (!busy) setThread(initial);
  }

  useEffect(() => {
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (pending) endRef.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [pending, thread.length]);

  // The list opens at its newest message: when the tab opens and when the thread changes. Only the list moves, not the page.
  useEffect(() => {
    const list = listRef.current;
    if (active && list) list.scrollTop = list.scrollHeight;
  }, [active, thread.length]);

  async function send(text: string) {
    const message = text.trim().slice(0, OS_VIEW.messageMax);
    if (!message || busy) return;
    setBusy(true);
    setError('');
    setPending(message);
    try {
      const res = await fetch('/api/os/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, today }),
      });
      const data = (await res.json().catch(() => null)) as (Partial<OsChatResponse> & { error?: string }) | null;
      if (res.ok && data && Array.isArray(data.history)) {
        setThread(data.history);
        setDraft('');
      } else {
        setError(data?.error || 'The coach could not answer. Try again.');
        setDraft(message);
      }
    } catch {
      setError('The coach could not answer. Try again.');
      setDraft(message);
    }
    setPending('');
    setBusy(false);
  }

  async function clear() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/os/chat', { method: 'DELETE' });
      if (res.ok) {
        setThread([]);
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error || 'Could not clear the chat. Try again.');
      }
    } catch {
      setError('Could not clear the chat. Try again.');
    }
    setBusy(false);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void send(draft);
  }

  const bubble = (role: OsChatMessage['role']) =>
    ({
      alignSelf: role === 'user' ? 'flex-end' : 'flex-start',
      maxWidth: '88%',
      padding: '10px 14px',
      borderRadius: T.radius,
      background: role === 'user' ? T.orangeTint : T.subtle,
      color: T.text,
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      fontSize: 15,
      lineHeight: 1.5,
    }) as const;
  const who = { display: 'block', fontSize: 12, fontWeight: 700, color: T.muted, marginBottom: 2 } as const;
  const sendOff = busy || !draft.trim();

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2 style={cardTitle}>ASK THE COACH</h2>
        {thread.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={clear}
            style={{
              minHeight: T.tap,
              padding: '0 4px',
              background: T.bg,
              border: 0,
              color: T.muted,
              fontFamily: 'inherit',
              fontSize: 14,
              textDecoration: 'underline',
              textUnderlineOffset: 3,
              cursor: busy ? 'default' : 'pointer',
              opacity: busy ? 0.6 : 1,
            }}
          >
            Clear chat
          </button>
        )}
      </div>

      {(thread.length > 0 || pending) && (
        <div ref={listRef} style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 420, overflowY: 'auto' }}>
          {thread.map((m, i) => (
            <div key={`${m.at}-${i}`} style={bubble(m.role)}>
              <span style={who}>{m.role === 'user' ? 'You' : 'Coach'}</span>
              {m.content}
            </div>
          ))}
          {pending && (
            <>
              <div style={bubble('user')}>
                <span style={who}>You</span>
                {pending}
              </div>
              <p role="status" style={{ margin: 0, color: T.muted, fontSize: 14 }}>
                Working…
              </p>
            </>
          )}
          <div ref={endRef} />
        </div>
      )}

      {thread.length === 0 && !pending && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={busy}
              onClick={() => void send(preset)}
              style={{
                minHeight: T.tap,
                padding: '8px 14px',
                borderRadius: T.radiusSm,
                border: `1px solid ${T.lineStrong}`,
                background: T.bg,
                color: T.text,
                fontFamily: 'inherit',
                fontSize: 14,
                textAlign: 'left',
                cursor: busy ? 'default' : 'pointer',
                opacity: busy ? 0.6 : 1,
              }}
            >
              {preset}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" style={{ margin: 0, color: T.redText, fontSize: 14 }}>
          {error}
        </p>
      )}

      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="os-chat-message" style={{ fontSize: 13, fontWeight: 700, color: T.muted }}>
          Message to the coach
        </label>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
          <textarea
            id="os-chat-message"
            rows={2}
            maxLength={OS_VIEW.messageMax}
            value={draft}
            placeholder="Ask about your week, a run or a class"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(draft);
              }
            }}
            style={{
              flex: 1,
              minWidth: 0,
              boxSizing: 'border-box',
              minHeight: T.tap,
              padding: '10px 12px',
              borderRadius: T.radiusSm,
              border: `1px solid ${T.lineField}`,
              background: T.bg,
              color: T.text,
              fontSize: 16,
              fontFamily: 'inherit',
              lineHeight: 1.4,
              resize: 'vertical',
            }}
          />
          <button type="submit" disabled={sendOff} style={{ ...buttonPrimary, fontFamily: 'inherit', cursor: sendOff ? 'default' : 'pointer', opacity: sendOff ? 0.6 : 1 }}>
            Send
          </button>
        </div>
      </form>
    </section>
  );
}
