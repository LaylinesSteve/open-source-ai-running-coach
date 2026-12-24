import { NextResponse } from 'next/server';
import { hasAccess } from '@/lib/auth';
import { getOsLinks, setOsLinks } from '@/lib/os-store';
import type { OsLinks, OsLinksResponse } from '@/lib/os-types';
import { hasStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

const MAX_SPLITS = 500;

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** Mark a gym class and a Strava activity as two sessions ('split'), or remove that mark ('unsplit'). */
export async function POST(request: Request) {
  if (!(await hasAccess())) return NextResponse.json({ error: 'Enter your passkey to continue.' }, { status: 401 });
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });

  const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  const { action, gymId, stravaId } = body;
  if ((action !== 'split' && action !== 'unsplit') || !isId(gymId) || !isId(stravaId)) {
    return NextResponse.json({ error: 'Send an action (split or unsplit), a gymId and a stravaId.' }, { status: 400 });
  }

  const current = await getOsLinks();
  const others = (Array.isArray(current?.splits) ? current.splits : []).filter(
    (p) => isId(p?.gymId) && isId(p?.stravaId) && !(p.gymId === gymId && p.stravaId === stravaId)
  );
  // The newest pairs are last, so the cap drops the oldest.
  const splits = action === 'split' ? [...others, { gymId, stravaId }].slice(-MAX_SPLITS) : others;
  const links: OsLinks = { splits };
  await setOsLinks(links);

  const response: OsLinksResponse = { ok: true, links };
  return NextResponse.json(response);
}
