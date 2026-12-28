'use client';

import { READINESS_RULES, restingRaisedDays, trendSlots, trendStats, type TrendSlot } from '@/lib/os-readiness';
import type { OsRecoveryTrend } from '@/lib/os-trends-types';
import { EmptyCard, Legend, Tile, TrendChart, legendItem, longDay, one } from './HrvCard';
import { T, card, cardTitle } from './theme';

/** The card needs no CSS of its own: the page gives the focus ring. */
export const CSS: string = '';

/** The card needs this many days with a resting heart rate for a line. */
const MIN_DAYS = 3;

/** Resting heart rate for up to 90 days, against the athlete's own normal. Lower is better. */
export default function RestingHrCard({ recovery, today }: { recovery: OsRecoveryTrend | undefined; today: string }) {
  const title = 'RESTING HEART RATE';
  if (!recovery) return <EmptyCard title={title} text="Your watch data is not here yet. If this stays, select Sync." />;
  if (!recovery.configured) return <EmptyCard title={title} text="Connect Garmin under Connections, and your resting heart rate shows here." />;

  const slots = trendSlots(Array.isArray(recovery.days) ? recovery.days : [], today, 'restingHr');
  const stats = trendStats(slots);
  if (stats.count < MIN_DAYS || !stats.latest) {
    return (
      <EmptyCard
        title={title}
        text={
          stats.count
            ? `Your watch has ${stats.count} ${stats.count === 1 ? 'day' : 'days'} of resting heart rate so far. The line shows here from ${MIN_DAYS} days. Sync your watch with Garmin Connect, then select Sync.`
            : 'No resting heart rate from your watch yet. Sync your watch with Garmin Connect, then select Sync.'
        }
      />
    );
  }

  const newest = slots.find((s) => s.date === stats.latest?.date) as TrendSlot;
  const hasBase = slots.some((s) => s.base !== undefined);
  const isToday = stats.latest.date === today;
  const raised = restingRaisedDays(slots);
  const summary = `From ${longDay(slots[0].date)} to ${longDay(slots[slots.length - 1].date)}, ${stats.count} days have a reading. The newest, ${longDay(newest.date)}: ${newest.text}.${
    stats.avg7 !== null ? ` The 7-day average is ${one(stats.avg7)} bpm.` : ''
  } Lower is better.`;

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>{title}</h2>
        <p style={{ margin: 0, color: T.muted, fontSize: 14, lineHeight: 1.45 }}>
          Your heart rate at rest, in beats per minute (bpm). Lower is better: it falls as you get fitter and rises when you are tired, ill or under stress.
        </p>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: 0 }}>
        <Tile
          label={isToday ? 'Today' : 'Newest day'}
          value={String(Math.round(stats.latest.value))}
          unit="bpm"
          note={isToday ? 'so far: it can change in the day' : longDay(stats.latest.date)}
        />
        <Tile
          label="7-day average"
          value={stats.avg7 === null ? '—' : one(stats.avg7)}
          unit={stats.avg7 === null ? undefined : 'bpm'}
          note={stats.n7 === 7 ? undefined : `${stats.n7} of 7 days`}
        />
        <Tile
          label="Your normal"
          value={newest.base === undefined ? '—' : one(newest.base)}
          unit={newest.base === undefined ? undefined : 'bpm'}
          note={newest.base === undefined ? 'needs 7 days' : 'middle of your last 28 days'}
        />
      </dl>
      <TrendChart slots={slots} name="Resting heart rate" summary={summary} reference={hasBase ? 'base' : 'none'} />
      <Legend>
        <span style={legendItem}>
          <span aria-hidden="true" style={{ width: 16, height: 3, background: T.text }} />
          Resting heart rate
        </span>
        {hasBase && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ width: 16, height: 0, borderTop: `2px dashed ${T.lineField}` }} />
            Your normal (dashed)
          </span>
        )}
        {slots.some((s) => s.care) && (
          <span style={legendItem}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: T.orange }} />
            {READINESS_RULES.restingRaised} bpm or more over your normal: take care
          </span>
        )}
      </Legend>
      {raised >= READINESS_RULES.restingRaisedDays ? (
        <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.orangeTint, fontSize: 14, lineHeight: 1.45, color: T.text }}>
          Take care: your resting heart rate is {READINESS_RULES.restingRaised} bpm or more over your normal for {raised} days in a row. That is a sign to rest.
        </p>
      ) : (
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted }}>
          A resting heart rate {READINESS_RULES.restingRaised} bpm or more over your normal for a few days is a sign to rest.
        </p>
      )}
    </section>
  );
}
