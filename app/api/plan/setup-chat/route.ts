import { NextResponse } from 'next/server';
import { GeminiLimitError } from '@/lib/gemini';
import { readPlanSetup } from '@/lib/plan-setup';
import { chatAboutPlanSetup, type PlanSetupChatMessage } from '@/lib/plan-setup-ai';

export const maxDuration = 60;

const MAX_MESSAGE_CHARS = 2000;
const MAX_MESSAGES_SENT = 20;

function readHistory(raw: unknown): PlanSetupChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const history: PlanSetupChatMessage[] = [];
  for (const entry of raw.slice(-MAX_MESSAGES_SENT)) {
    const e = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const content = typeof e.content === 'string' ? e.content.slice(0, MAX_MESSAGE_CHARS).trim() : '';
    if (content && (e.role === 'user' || e.role === 'assistant')) history.push({ role: e.role, content });
  }
  // Gemini wants the first turn to be the runner's.
  while (history[0]?.role === 'assistant') history.shift();
  return history;
}

/** The runner's local date, so "May 8" means the next May 8 where they live. */
function readToday(raw: unknown): string {
  const server = new Date().toISOString().slice(0, 10);
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return server;
  // Time zones differ by at most a day from UTC.
  const diffDays = Math.abs(Date.parse(`${raw}T00:00:00Z`) - Date.parse(`${server}T00:00:00Z`)) / 86400000;
  return diffDays <= 1 ? raw : server;
}

/**
 * The chat above the new-plan form. The page sends the form as it is now; the
 * reply says which fields to fill in. Nothing is stored.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) return NextResponse.json({ error: 'Type a message first.' }, { status: 400 });
  if (message.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json({ error: 'That message is too long.' }, { status: 400 });
  }
  const today = readToday(body.today);
  try {
    const result = await chatAboutPlanSetup(readPlanSetup(body.form, today), readHistory(body.history), message, today);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof GeminiLimitError) return NextResponse.json({ error: e.message }, { status: 429 });
    console.error('Plan setup chat failed:', e instanceof Error ? e.message : 'unknown error');
    return NextResponse.json({ error: 'Could not get an answer. Try again.' }, { status: 502 });
  }
}
