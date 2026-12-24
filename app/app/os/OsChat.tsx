'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { OS_VIEW, type OsChatMessage, type OsChatResponse } from '@/lib/os-types';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const PRESETS = ['Sum up my week', 'How do I fit my long run around class?', 'Should I run before or after class today?'];

export default function OsChat({ initial, today }: { initial: OsChatMessage[]; today: string }) {
  const [seen, setSeen] = useState(initial);
  const [thread, setThread] = useState(initial);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  // The server copy is the saved thread, so a new snapshot replaces the local one.
  if (seen !== initial) {
    setSeen(initial);
    if (!busy) setThread(initial);
  }

  useEffect(() => {
    if (pending) endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [pending, thread.length]);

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
      padding: '10px 12px',
      borderRadius: 10,
      background: role === 'user' ? 'rgba(232, 93, 4, 0.16)' : '#1f1f1f',
      border: `1px solid ${role === 'user' ? 'rgba(232, 93, 4, 0.4)' : '#262626'}`,
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      fontSize: '0.92rem',
      lineHeight: 1.5,
    }) as const;

  return (
    <section style={{ background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <style>{`
        .os-chip:hover:not(:disabled) { border-color: #a3a3a3; color: #f5f5f5; }
        .os-chat-input:focus { outline: 2px solid #e85d04; outline-offset: 1px; }
        .os-link-button:hover:not(:disabled) { color: #f5f5f5; }
      `}</style>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontWeight: 400, fontSize: '1.4rem', letterSpacing: '0.03em' }}>ASK THE COACH</h2>
        {thread.length > 0 && (
          <button
            type="button"
            className="os-link-button"
            disabled={busy}
            onClick={clear}
            style={{ minHeight: 40, padding: '0 4px', background: 'transparent', border: 'none', color: '#a3a3a3', fontSize: '0.85rem', textDecoration: 'underline', textUnderlineOffset: 3, cursor: busy ? 'default' : 'pointer' }}
          >
            Clear chat
          </button>
        )}
      </div>

      {(thread.length > 0 || pending) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 420, overflowY: 'auto' }}>
          {thread.map((m, i) => (
            <div key={`${m.at}-${i}`} style={bubble(m.role)}>
              <span className="os-chat-who" style={{ display: 'block', fontSize: '0.7rem', fontWeight: 600, color: '#737373', marginBottom: 2 }}>
                {m.role === 'user' ? 'You' : 'Coach'}
              </span>
              {m.content}
            </div>
          ))}
          {pending && (
            <>
              <div style={bubble('user')}>
                <span style={{ display: 'block', fontSize: '0.7rem', fontWeight: 600, color: '#737373', marginBottom: 2 }}>You</span>
                {pending}
              </div>
              <p role="status" style={{ margin: 0, color: '#a3a3a3', fontSize: '0.88rem' }}>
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
              className="os-chip"
              disabled={busy}
              onClick={() => void send(preset)}
              style={{
                minHeight: 40,
                padding: '8px 14px',
                borderRadius: 999,
                border: '1px solid #404040',
                background: 'transparent',
                color: '#a3a3a3',
                fontSize: '0.88rem',
                textAlign: 'left',
                cursor: busy ? 'default' : 'pointer',
              }}
            >
              {preset}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" style={{ margin: 0, color: '#f87171', fontSize: '0.9rem' }}>
          {error}
        </p>
      )}

      <form onSubmit={submit} style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
        <label htmlFor="os-chat-message" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
          Message to the coach
        </label>
        <textarea
          id="os-chat-message"
          className="os-chat-input"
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
            padding: '10px 12px',
            borderRadius: 8,
            border: '1px solid #262626',
            background: '#0a0a0a',
            color: '#f5f5f5',
            fontSize: '1rem',
            fontFamily: 'inherit',
            lineHeight: 1.4,
            resize: 'vertical',
          }}
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          style={{
            minHeight: 44,
            padding: '0 18px',
            borderRadius: 8,
            border: 'none',
            background: '#e85d04',
            color: '#fff',
            fontWeight: 600,
            fontSize: '0.95rem',
            cursor: busy || !draft.trim() ? 'default' : 'pointer',
            opacity: busy || !draft.trim() ? 0.6 : 1,
          }}
        >
          Send
        </button>
      </form>
    </section>
  );
}
