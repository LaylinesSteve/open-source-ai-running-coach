import { NextResponse } from 'next/server';
import { chatAboutForm, reviewForm } from '@/lib/form-ai';
import type { FormChatMessage, FormReview, RunForm } from '@/lib/form-trends';
import { GeminiLimitError } from '@/lib/gemini';

/**
 * The work behind the form review and chat routes. The owner's Garmin page and the form
 * records hold the same data, so both sets of routes call these after they load it and check access.
 */

const MAX_MESSAGE_CHARS = 2000;
const MAX_MESSAGES_STORED = 40;
const MAX_MESSAGES_SENT = 20;

function hasRunning(runs: RunForm[]): boolean {
  return runs.some((run) => run.runningMinutes > 0);
}

function aiError(e: unknown, what: string, message: string): NextResponse {
  if (e instanceof GeminiLimitError) {
    return NextResponse.json({ error: e.message }, { status: 429 });
  }
  console.error(`${what} failed:`, e instanceof Error ? e.message : 'unknown error');
  return NextResponse.json({ error: message }, { status: 502 });
}

export async function formReviewResponse(
  runs: RunForm[],
  save: (review: FormReview) => Promise<void>
): Promise<NextResponse> {
  if (!hasRunning(runs)) {
    return NextResponse.json({ error: 'Add your runs first.' }, { status: 400 });
  }
  try {
    const review = { text: await reviewForm(runs), at: new Date().toISOString() };
    await save(review);
    return NextResponse.json({ review });
  } catch (e) {
    return aiError(e, 'Form review', 'Could not write the review. Try again.');
  }
}

export async function formChatResponse(
  request: Request,
  load: () => Promise<{ runs: RunForm[]; history: FormChatMessage[] }>,
  save: (messages: FormChatMessage[]) => Promise<void>,
  today: string
): Promise<NextResponse> {
  const { message } = (await request.json().catch(() => ({}))) as { message?: unknown };
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text) return NextResponse.json({ error: 'Type a question first.' }, { status: 400 });
  if (text.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json({ error: 'That message is too long.' }, { status: 400 });
  }

  try {
    const { runs, history } = await load();
    if (!hasRunning(runs)) {
      return NextResponse.json({ error: 'Add your runs first.' }, { status: 400 });
    }
    const reply = await chatAboutForm(runs, history.slice(-MAX_MESSAGES_SENT), text, today);
    const at = new Date().toISOString();
    const messages = [
      ...history,
      { role: 'user' as const, content: text, at },
      { role: 'assistant' as const, content: reply, at },
    ].slice(-MAX_MESSAGES_STORED);
    await save(messages);
    return NextResponse.json({ messages });
  } catch (e) {
    return aiError(e, 'Form chat', 'Could not get an answer. Try again.');
  }
}
