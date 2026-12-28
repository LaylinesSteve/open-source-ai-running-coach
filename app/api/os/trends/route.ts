import { NextRequest, NextResponse } from 'next/server';
import { osRoute } from '@/lib/os-access';
import { loadLogEntries, osToday } from '@/lib/os-data';
import { getRecoveryStore, recoveryConfigured } from '@/lib/os-recovery';
import { YEAR_DAYS, type OsRecoveryTrend, type OsTrends } from '@/lib/os-trends-types';
import { buildYear, recoveryPoints } from '@/lib/os-year';
import { hasStore } from '@/lib/store';
import { addDaysYmd } from '@/lib/training-log';

export const dynamic = 'force-dynamic';

/**
 * The data of the extra Trends cards: the training log of the last YEAR_DAYS days and the stored recovery days.
 * It reads the store only, with no call to Strava or Garmin. The page asks for it when Trends first shows,
 * so the first load of the page does not pay for a year of log.
 */
async function handleGET(request: NextRequest) {
  if (!hasStore()) return NextResponse.json({ error: 'Storage is not configured.', code: 'no_store' }, { status: 503 });
  const today = await osToday(request.nextUrl.searchParams.get('today') ?? undefined);

  // The two reads are independent: a failed recovery read must not empty the year cards.
  const [entries, recovery] = await Promise.all([
    loadLogEntries(addDaysYmd(today, -(YEAR_DAYS - 1)), today),
    (async (): Promise<OsRecoveryTrend> => {
      if (!recoveryConfigured()) return { configured: false, days: [] };
      try {
        return { configured: true, days: recoveryPoints((await getRecoveryStore()).days, today) };
      } catch {
        return { configured: true, days: [] };
      }
    })(),
  ]);

  const response: OsTrends = { today, year: buildYear(entries, today), recovery };
  return NextResponse.json(response, { headers: { 'Cache-Control': 'no-store' } });
}

export const GET = osRoute(handleGET);
