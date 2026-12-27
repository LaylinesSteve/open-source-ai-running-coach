import { NextResponse } from 'next/server';
import { osRoute } from '@/lib/os-access';
import { osKey } from '@/lib/os-actor';
import { osToday } from '@/lib/os-data';
import { loadRecoverySnapshot, recoveryConfigured, syncRecovery } from '@/lib/os-recovery';
import { countAttempt, hasStore } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SYNCS_PER_HOUR = 20;

/** Read the recovery data from Garmin, then answer with the fresh snapshot. Owner only. */
async function handlePOST(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });

  if ((await countAttempt(osKey('os-recovery'), 3600)) > SYNCS_PER_HOUR) {
    return NextResponse.json({ error: 'Too many syncs. Try again in an hour.', code: 'limit' }, { status: 429 });
  }

  const body = (await request.json().catch(() => ({}))) as { today?: string } | null;
  const today = await osToday(body?.today);

  // Without a key there is nothing to sync: the snapshot says configured: false.
  const result = recoveryConfigured() ? await syncRecovery(today) : { ok: false };
  const snapshot = await loadRecoverySnapshot(today);
  return NextResponse.json({ ...snapshot, ok: result.ok });
}

export const POST = osRoute(handlePOST, { ownerOnly: true });
