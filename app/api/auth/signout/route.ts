import { NextResponse } from 'next/server';
import { clearSessionCookie, endAllSessions, getSessionUser } from '@/lib/users';

export const dynamic = 'force-dynamic';

/** Signs the user out. With { everywhere: true } every other device is signed out too. */
export async function POST(request: Request) {
  // A form or a script on another site cannot send JSON with this header, so another site cannot sign the user out.
  if ((request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 415 });
  }
  const body = (await request.json().catch(() => null)) as { everywhere?: unknown } | null;
  const user = await getSessionUser();
  if (user && body?.everywhere === true) await endAllSessions(user.id);
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
