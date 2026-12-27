import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { osRoute } from '@/lib/os-access';
import { currentActor, osKey } from '@/lib/os-actor';
import { countAttempt, deleteFormRecord, FORM_RECORD_ID_RE, getFormRecord, hasStore, setFormRecord } from '@/lib/store';
import { getUserFormRecord, setUserFormRecord } from '@/lib/users';

export const dynamic = 'force-dynamic';

/** A user makes one form page. More tries in a day are a loop or a fault. */
const MAX_PER_DAY = 10;
const DAY_SEC = 60 * 60 * 24;

/** Another site cannot send this request: it needs a JSON body, and a browser sends that across sites only after a check that this app does not allow. */
function jsonOnly(request: Request): boolean {
  return (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

/**
 * Gives the address of the running form page of the account. The owner has the form page of the site.
 * A signed-in user gets a private form page: the one of the account; else the page that this browser used before
 * the sign-in (body { saved }), which the account then keeps; else a new page.
 * A form page is open to each person who has its link, so to keep a known page gives no new access.
 */
async function handlePOST(request: Request) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  if (!jsonOnly(request)) return NextResponse.json({ error: 'Send JSON.' }, { status: 415 });
  const actor = currentActor();
  if (actor.kind !== 'user') return NextResponse.json({ ok: true, href: '/app/running-form' });

  const held = await getUserFormRecord(actor.userId);
  if (held && (await getFormRecord(held))) return NextResponse.json({ ok: true, href: `/app/running-form/${held}` });
  if ((await countAttempt(osKey('os-form-create'), DAY_SEC)) > MAX_PER_DAY) {
    return NextResponse.json({ error: 'Too many tries today. Try again tomorrow.', code: 'limit' }, { status: 429 });
  }

  // The page that this browser used before the sign-in, when it is still there.
  const body = (await request.json().catch(() => null)) as { saved?: unknown } | null;
  const saved = typeof body?.saved === 'string' && FORM_RECORD_ID_RE.test(body.saved) ? body.saved : '';
  if (saved && (await getFormRecord(saved))) {
    const kept = await setUserFormRecord(actor.userId, saved, held);
    return NextResponse.json({ ok: true, href: `/app/running-form/${kept}` });
  }

  const record = { id: randomBytes(6).toString('hex'), createdAt: new Date().toISOString(), runs: [] };
  await setFormRecord(record);
  const kept = await setUserFormRecord(actor.userId, record.id, held);
  // Another request of the same user was first: its page stays, and this empty one goes.
  if (kept !== record.id) await deleteFormRecord(record).catch(() => {});
  return NextResponse.json({ ok: true, href: `/app/running-form/${kept}` });
}

export const POST = osRoute(handlePOST);
