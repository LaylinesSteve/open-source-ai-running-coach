import { NextResponse } from 'next/server';
import { aiBudgetLeft, osRoute } from '@/lib/os-access';
import { rulesNotes, todayNotes } from '@/lib/os-coach';
import { loadOsSnapshot, setStoredNotes } from '@/lib/os-data';
import { hasStore } from '@/lib/store';
import type { OsBriefRequest, OsBriefResponse } from '@/lib/os-types';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** Today's notes. The path keeps its old name (it returned the coach brief before). */
async function handlePOST(request: Request) {
  if (!hasStore()) {
    return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  }

  const body = (await request.json().catch(() => ({}))) as Partial<OsBriefRequest> | null;

  try {
    const s = await loadOsSnapshot(body?.today, { form: false });

    // The snapshot holds the stored coach notes only when their signature equals the current one: no new AI call.
    if (!body?.force && s.notes.source === 'ai') {
      return NextResponse.json({ ok: true, notes: s.notes, cached: true } satisfies OsBriefResponse);
    }
    // With no AI key the rule notes are the answer.
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({ ok: true, notes: rulesNotes(s), cached: false } satisfies OsBriefResponse);
    }

    // A user with no AI budget left gets the rule notes, as with no AI key.
    if (!(await aiBudgetLeft())) {
      return NextResponse.json({ ok: true, notes: rulesNotes(s), cached: false } satisfies OsBriefResponse);
    }

    // todayNotes does not throw: a failed AI call gives the rule notes.
    const notes = await todayNotes(s);
    // Only coach notes are stored, so a failed call is tried again on the next visit.
    if (notes.source === 'ai') await setStoredNotes(notes).catch(() => {});
    return NextResponse.json({ ok: true, notes, cached: false } satisfies OsBriefResponse);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Today's notes failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const POST = osRoute(handlePOST);
