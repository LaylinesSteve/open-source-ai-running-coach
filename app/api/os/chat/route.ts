import { NextResponse } from 'next/server';
import { aiBudgetLeft, osRoute } from '@/lib/os-access';
import { GeminiLimitError } from '@/lib/gemini';
import { osChat } from '@/lib/os-coach';
import { loadOsSnapshot } from '@/lib/os-data';
import { getOsChat, setOsChat } from '@/lib/os-store';
import { hasStore } from '@/lib/store';
import { OS_VIEW, type OsChatMessage, type OsChatRequest, type OsChatResponse } from '@/lib/os-types';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** The guards that POST and DELETE share. Null when the request can continue. */
async function denied(needsAi: boolean): Promise<NextResponse | null> {
  if (!hasStore()) {
    return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  }
  if (needsAi && !process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: 'The AI coach is not configured.', code: 'no_ai' }, { status: 503 });
  }
  return null;
}

async function handlePOST(request: Request) {
  const stop = await denied(true);
  if (stop) return stop;

  const body = (await request.json().catch(() => ({}))) as Partial<OsChatRequest> | null;
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) {
    return NextResponse.json({ error: 'A message is required.' }, { status: 400 });
  }
  if (message.length > OS_VIEW.messageMax) {
    return NextResponse.json({ error: 'The message is too long.' }, { status: 400 });
  }

  if (!(await aiBudgetLeft())) {
    return NextResponse.json({ error: 'You reached the coach limit for this hour. Try again later.', code: 'limit' }, { status: 429 });
  }

  try {
    const s = await loadOsSnapshot(body?.today, { form: 'coach' });
    const prior = await getOsChat();
    const reply = await osChat(s, prior, message);

    const at = new Date().toISOString();
    const history: OsChatMessage[] = [
      ...prior,
      { role: 'user' as const, content: message, at },
      { role: 'assistant' as const, content: reply, at },
    ].slice(-OS_VIEW.chatStored);
    await setOsChat(history);

    return NextResponse.json({ ok: true, reply, history } satisfies OsChatResponse);
  } catch (e) {
    if (e instanceof GeminiLimitError) {
      return NextResponse.json({ error: e.message, code: 'limit' }, { status: 429 });
    }
    const errMsg = e instanceof Error ? e.message : 'The coach chat failed.';
    return NextResponse.json({ error: errMsg }, { status: 500 });
  }
}

async function handleDELETE() {
  // To clear the thread needs no AI key.
  const stop = await denied(false);
  if (stop) return stop;
  await setOsChat([]);
  return NextResponse.json({ ok: true });
}

export const POST = osRoute(handlePOST);
export const DELETE = osRoute(handleDELETE);
