import { NextRequest, NextResponse } from 'next/server';
import { hasAccess } from '@/lib/auth';
import { loadLogEntries, osToday } from '@/lib/os-data';
import { OS_DATE_RE, OS_VIEW, type OsLogResponse } from '@/lib/os-types';
import { hasStore } from '@/lib/store';
import { addDaysYmd } from '@/lib/training-log';

export const dynamic = 'force-dynamic';

/** One page of the merged log: the OS_VIEW.logPageDays days before `before`. */
export async function GET(request: NextRequest) {
  if (!(await hasAccess())) return NextResponse.json({ error: 'Enter your passkey to continue.' }, { status: 401 });
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });

  const param = request.nextUrl.searchParams.get('before');
  if (param !== null && (!OS_DATE_RE.test(param) || Number.isNaN(Date.parse(param + 'T00:00:00Z')))) {
    return NextResponse.json({ error: 'The before value must be a date (YYYY-MM-DD).' }, { status: 400 });
  }
  let before = param ?? addDaysYmd(await osToday(), 1);
  // A gap in training (an injury, a break) must not end the paging, so empty pages are skipped.
  // Paging stops after about one year with no entries.
  for (let page = 0; page < 13; page++) {
    const to = addDaysYmd(before, -1);
    const from = addDaysYmd(before, -OS_VIEW.logPageDays);
    const entries = await loadLogEntries(from, to);
    if (entries.length) {
      const response: OsLogResponse = { entries, nextBefore: from };
      return NextResponse.json(response);
    }
    before = from;
  }
  const response: OsLogResponse = { entries: [], nextBefore: null };
  return NextResponse.json(response);
}
