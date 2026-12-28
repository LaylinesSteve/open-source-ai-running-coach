'use client';

import { useEffect, useRef, useState } from 'react';
import type { OsRunDetails, OsTrends } from '@/lib/os-trends-types';

/** The page asks the run-detail route again while runs are pending: at most this many reads, and not longer than this. */
const MAX_DETAIL_CALLS = 12;
const DETAIL_BUDGET_MS = 90_000;
const DETAIL_PAUSE_MS = 600;

export type TrendsData = {
  /** Undefined while the data loads, and when the read failed. */
  trends: OsTrends | undefined;
  /** True when the year and the watch data could not be read. */
  failed: boolean;
  details: OsRunDetails | undefined;
  /** True until the first answer of the run-detail route. */
  detailsLoading: boolean;
};

/**
 * The data of the extra Trends cards. Nothing is read before Trends shows for the first time:
 * most visits to the page never open it, and the run details cost Strava requests.
 * `version` changes when the data behind the cards changes (a sync, a new day): the cards then read again,
 * and keep the old numbers on the screen until the new ones are there.
 */
export function useTrends(active: boolean, today: string, version: string): TrendsData {
  /** The version that was read last. */
  const loaded = useRef<string | null>(null);
  /** The number of the newest read. An older read must not write over a newer one. */
  const run = useRef(0);
  const [trends, setTrends] = useState<OsTrends | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [details, setDetails] = useState<OsRunDetails | undefined>(undefined);
  const [detailsLoading, setDetailsLoading] = useState(true);

  // Leaving the page stops every read. The next mount (also the second mount of React's strict mode) reads again.
  useEffect(
    () => () => {
      run.current += 1;
      loaded.current = null;
    },
    []
  );

  useEffect(() => {
    if (!active || loaded.current === version) return;
    loaded.current = version;
    const mine = ++run.current;
    const current = () => run.current === mine;

    void (async () => {
      try {
        const res = await fetch(`/api/os/trends?today=${encodeURIComponent(today)}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('trends');
        const data = (await res.json()) as OsTrends;
        if (!data?.year || !data.recovery) throw new Error('trends');
        if (current()) {
          setTrends(data);
          setFailed(false);
        }
      } catch {
        // Numbers of an earlier read stay. With none, the page says that the cards could not load.
        if (current()) setFailed(true);
      }
    })();

    void (async () => {
      const start = Date.now();
      let reads = 0;
      while (current() && reads < MAX_DETAIL_CALLS && Date.now() - start < DETAIL_BUDGET_MS) {
        let data: OsRunDetails;
        try {
          const res = await fetch('/api/os/run-detail', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ today }),
          });
          if (!res.ok) throw new Error('run-detail');
          data = (await res.json()) as OsRunDetails;
          if (!Array.isArray(data?.runs)) throw new Error('run-detail');
        } catch {
          // Keep what an earlier call gave. With nothing yet, the cards show that Strava did not answer.
          if (current()) {
            setDetails((before) => before ?? { runs: [], pending: 1, stopped: 'error' });
            setDetailsLoading(false);
          }
          return;
        }
        if (!current()) return;
        // Another call (a second tab) is reading: wait for it. This answer is not one of the reads.
        if (!data.busy) reads += 1;
        const more = data.pending > 0 && !data.stopped;
        const last = reads >= MAX_DETAIL_CALLS || Date.now() - start >= DETAIL_BUDGET_MS;
        // After the last call the cards must not wait for more: the rest comes on the next visit.
        setDetails(last && more ? { ...data, pending: 0 } : data);
        setDetailsLoading(false);
        if (!more) return;
        await new Promise((resolve) => setTimeout(resolve, data.busy ? 2000 : DETAIL_PAUSE_MS));
      }
    })();
  }, [active, today, version]);

  return { trends, failed, details, detailsLoading };
}
