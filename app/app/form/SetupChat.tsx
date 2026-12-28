'use client';

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { FIELD_LABELS, type PlanSetupFields, type PlanSetupKey } from '@/lib/plan-setup';

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  filled?: string[];
  lookedUp?: { name: string; website: string };
};

function localToday(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/**
 * A chat above the new-plan form. The runner describes the race in their own
 * words; the coach fills in the form fields, and the runner checks them before
 * generating the plan. The chat stays on this page and is not saved.
 */
export default function SetupChat({
  form,
  onFill,
}: {
  form: PlanSetupFields;
  onFill: (fields: Partial<PlanSetupFields>, raceDateGuessed: boolean) => void;
}) {
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [chat, asking]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || asking) return;
    setAsking(message);
    setDraft('');
    setError('');
    try {
      const res = await fetch('/api/plan/setup-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          form,
          history: chat.map(({ role, content }) => ({ role, content })),
          message,
          today: localToday(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        fields?: Partial<PlanSetupFields>;
        raceDateGuessed?: boolean;
        lookedUp?: { name: string; website: string };
        error?: string;
      };
      if (res.ok && data.reply) {
        const fields = data.fields ?? {};
        const filled = (Object.keys(fields) as PlanSetupKey[]).map((key) => FIELD_LABELS[key]).filter(Boolean);
        onFill(fields, data.raceDateGuessed === true);
        setChat((current) => [
          ...current,
          { role: 'user', content: message },
          { role: 'assistant', content: data.reply as string, filled, lookedUp: data.lookedUp },
        ]);
      } else {
        setError(data.error ?? 'Could not get an answer. Try again.');
        setDraft(message);
      }
    } catch {
      setError('Could not get an answer. Try again.');
      setDraft(message);
    }
    setAsking(null);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(draft);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send(draft);
    }
  }

  const shown: ChatMessage[] = asking ? [...chat, { role: 'user', content: asking }] : chat;

  return (
    <section
      aria-labelledby="setup-chat-title"
      style={{
        background: 'var(--c-card)',
        border: '1px solid var(--c-line)',
        borderRadius: 12,
        padding: 16,
        marginBottom: 28,
      }}
    >
      <h2 id="setup-chat-title" style={{ fontSize: '1rem', fontWeight: 600, marginBottom: 6 }}>
        Rather just talk it through?
      </h2>
      <p style={{ color: 'var(--c-muted)', fontSize: '0.85rem', lineHeight: 1.5, marginBottom: 12 }}>
        Tell the coach about your race and your running. It fills in the form below for you to check before you
        generate your plan.
      </p>

      {shown.length > 0 && (
        <div
          ref={listRef}
          role="log"
          aria-live="polite"
          aria-label="Chat with the coach"
          style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 12 }}
        >
          {shown.map((m, i) => (
            <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '88%' }}>
              <div
                style={{
                  background: m.role === 'user' ? 'var(--c-accent-tint)' : 'var(--c-raise)',
                  border: `1px solid ${m.role === 'user' ? 'color-mix(in srgb, var(--c-accent) 40%, transparent)' : 'var(--c-line)'}`,
                  borderRadius: 10,
                  padding: '8px 12px',
                  fontSize: '0.9rem',
                  lineHeight: 1.45,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {m.content}
              </div>
              {m.lookedUp && (
                <p style={{ color: 'var(--c-faint)', fontSize: '0.75rem', marginTop: 4 }}>
                  Looked up online: {m.lookedUp.name}
                  {m.lookedUp.website && (
                    <>
                      {' · '}
                      <a href={m.lookedUp.website} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--c-accent-text)' }}>
                        race website
                      </a>
                    </>
                  )}
                </p>
              )}
              {m.filled && m.filled.length > 0 && (
                <p style={{ color: 'var(--c-faint)', fontSize: '0.75rem', marginTop: 4 }}>Filled in: {m.filled.join(', ')}</p>
              )}
            </div>
          ))}
          {asking && (
            <div style={{ alignSelf: 'flex-start', color: 'var(--c-faint)', fontSize: '0.85rem', padding: '4px 2px' }}>
              {chat.length === 0 ? 'Thinking… (looking up a race can take a few seconds)' : 'Thinking…'}
            </div>
          )}
        </div>
      )}

      <form onSubmit={onSubmit} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          rows={3}
          maxLength={2000}
          aria-label="Message to the coach"
          placeholder={
            chat.length
              ? 'Reply to the coach…'
              : 'e.g. My first 50K is on Oct 11. I run about 25 miles a week over 4 days and want to finish feeling good.'
          }
          style={{
            flex: 1,
            padding: '10px 12px',
            background: 'var(--c-card)',
            border: '1px solid var(--c-line-field)',
            borderRadius: 8,
            color: 'var(--c-text)',
            fontSize: 16,
            resize: 'vertical',
            fontFamily: 'inherit',
          }}
        />
        <button
          type="submit"
          disabled={!draft.trim() || !!asking}
          style={{
            padding: '10px 16px',
            background: draft.trim() && !asking ? 'var(--c-accent-strong)' : 'color-mix(in srgb, var(--c-accent-strong) 30%, var(--c-bg))',
            // White is for the orange fill only: the pale fill of the disabled button takes the text color of the page.
            color: draft.trim() && !asking ? '#fff' : 'var(--c-text)',
            border: 'none',
            borderRadius: 8,
            fontWeight: 600,
            fontSize: '0.9rem',
            cursor: draft.trim() && !asking ? 'pointer' : 'not-allowed',
          }}
        >
          Send
        </button>
      </form>
      {error && <p style={{ color: 'var(--c-accent-text)', fontSize: '0.85rem', marginTop: 8 }}>{error}</p>}
    </section>
  );
}
