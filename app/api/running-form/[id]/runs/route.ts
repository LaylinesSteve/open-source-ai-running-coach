import { NextResponse } from 'next/server';
import { MAX_RUNS_PER_UPLOAD, mergeRuns, sanitizeRunForm } from '@/lib/form-record';
import type { RunForm } from '@/lib/form-trends';
import { getFormRecord, setFormRecord } from '@/lib/store';

/**
 * Add runs that the athlete's browser read from their FIT files. The files stay on their device;
 * only the form numbers arrive here. The page sends batches one after another, not at the same time.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await getFormRecord(id);
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { runs?: unknown } | null;
  if (!Array.isArray(body?.runs) || body.runs.length > MAX_RUNS_PER_UPLOAD) {
    return NextResponse.json({ error: `Send 1 to ${MAX_RUNS_PER_UPLOAD} runs at a time.` }, { status: 400 });
  }
  const runs = body.runs.map(sanitizeRunForm).filter((run): run is RunForm => run !== null);

  record.runs = mergeRuns(record.runs, runs);
  record.updatedAt = new Date().toISOString();
  await setFormRecord(record);
  return NextResponse.json({ added: runs.length, skipped: body.runs.length - runs.length, runs: record.runs, updatedAt: record.updatedAt });
}
