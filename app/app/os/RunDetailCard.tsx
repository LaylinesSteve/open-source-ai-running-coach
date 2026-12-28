'use client';

import { useId, useState, type CSSProperties } from 'react';
import type { OsRunDetail, OsRunDetails } from '@/lib/os-trends-types';
import {
  agoText,
  detailRuns,
  easySentence,
  fmtMi,
  fmtPace,
  isNum,
  longDay,
  runSummary,
  splitText,
  splitView,
  zoneView,
  type SplitBar,
  type SplitView,
  type ZoneView,
} from '@/lib/os-run-view';
import { T, card, cardTitle, eyebrow } from './theme';

/** CSS of the card. The page adds it to its own rules. */
export const CSS: string = `
  .os-rundetail-scroll:focus-visible { outline: 2px solid ${T.text}; outline-offset: 2px; }
  .os-rundetail-select:focus-visible { outline: 2px solid ${T.text}; outline-offset: 2px; }
`;

/** The height of the tallest split bar, px. */
const BAR_H = 96;
/** The width of one mile, px. A pace label such as "10:42" fits. */
const COL_W = 40;

/** Text for a screen reader only. */
const srOnly: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

/** Zones 1 and 2 are easy (green), zone 3 is steady (dark grey), zones 4 and 5 are hard (orange). The name says it too. */
const ZONE_FILL = [T.green, T.green, T.ink, T.orange, T.orange] as const;

function Tile({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 12, color: T.muted }}>{label}</dt>
      <dd style={{ margin: '2px 0 0', fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>
        {value}
        {unit && <span style={{ fontSize: 18, color: T.faint }}> {unit}</span>}
      </dd>
      {note && <dd style={{ margin: '4px 0 0', fontSize: 12, fontWeight: 600, color: T.muted, overflowWrap: 'anywhere' }}>{note}</dd>}
    </div>
  );
}

function mileNote(bar: SplitBar): string {
  return `Mile ${bar.mile}${isNum(bar.hr) ? ` · ${Math.round(bar.hr)} bpm` : ''}`;
}

function Splits({ view }: { view: SplitView }) {
  const { bars, fastest, slowest, anyHr } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h3 style={{ ...eyebrow, margin: 0 }}>Mile splits</h3>
      {fastest && slowest && (
        <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, margin: 0 }}>
          <Tile label="Fastest mile" value={fmtPace(fastest.pace)} unit="/mi" note={mileNote(fastest)} />
          <Tile label="Slowest mile" value={fmtPace(slowest.pace)} unit="/mi" note={mileNote(slowest)} />
        </dl>
      )}
      {/* The list scrolls sideways on a long run. It takes the focus, so the arrow keys scroll it. */}
      <div
        className="os-rundetail-scroll"
        tabIndex={0}
        role="group"
        aria-label={`Mile splits, ${bars.length} ${bars.length === 1 ? 'split' : 'splits'}. Scroll sideways to see all miles.`}
        style={{ overflowX: 'auto', overflowY: 'hidden', borderRadius: T.radiusSm, paddingBottom: 4 }}
      >
        <ol style={{ display: 'flex', gap: 2, listStyle: 'none', margin: 0, padding: 0, width: 'max-content', minWidth: '100%', fontVariantNumeric: T.nums }}>
          {bars.map((b) => (
            <li key={b.mile} style={{ position: 'relative', flex: `0 0 ${COL_W}px`, width: COL_W, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <span style={srOnly}>
                {splitText(b)}
                {b.fastest ? ', the fastest mile' : b.slowest ? ', the slowest mile' : ''}
              </span>
              <span aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                <span style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', height: BAR_H + 18, width: '100%' }}>
                  <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: b.fastest || b.slowest ? 700 : 400, color: T.text, whiteSpace: 'nowrap' }}>{fmtPace(b.pace)}</span>
                  <span
                    style={{
                      display: 'block',
                      width: `${Math.round(b.width * (COL_W - 6))}px`,
                      height: Math.max(4, Math.round((b.height / 100) * BAR_H)),
                      marginTop: 2,
                      borderRadius: '3px 3px 0 0',
                      background: T.orange,
                      // The fastest and slowest mile have a dark frame, so the mark is more than the height.
                      boxShadow: b.fastest || b.slowest ? `inset 0 0 0 2px ${T.text}` : undefined,
                    }}
                  />
                </span>
                <span style={{ width: '100%', borderTop: `1px solid ${T.lineStrong}`, paddingTop: 3, textAlign: 'center', fontSize: 12, lineHeight: '16px', color: T.muted }}>
                  {b.part ? `+${b.mi.toFixed(1)}` : b.mile}
                </span>
                {anyHr && <span style={{ fontSize: 12, lineHeight: '16px', color: T.muted }}>{isNum(b.hr) ? Math.round(b.hr) : '–'}</span>}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted }}>
        A taller bar is a faster mile. The number on top is the pace per mile{anyHr ? ', and the number under the mile is the average heart rate' : ''}.
        {bars.some((b) => b.part) ? ' The last, narrow bar is a part of a mile.' : ''}
        {fastest && slowest ? ' The fastest and slowest mile have a dark frame.' : ''}
      </p>
    </div>
  );
}

function Zones({ view, thresholdHr }: { view: ZoneView; thresholdHr: number | undefined }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h3 style={{ ...eyebrow, margin: 0 }}>Time in heart rate zones</h3>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8, fontVariantNumeric: T.nums }}>
        {view.rows.map((z) => (
          <li key={z.zone} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, color: T.text }}>
              <span style={{ minWidth: 0 }}>
                <span style={{ fontWeight: 700 }}>
                  {z.zone} {z.name}
                </span>
                {z.range && <span style={{ color: T.muted }}> · {z.range}</span>}
              </span>
              <span style={{ whiteSpace: 'nowrap' }}>
                {z.min} min · {z.pct}%
              </span>
            </span>
            <span aria-hidden="true" style={{ display: 'block', height: 10, borderRadius: 5, background: T.subtle, overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${z.pct}%`, minWidth: z.sec > 0 ? 3 : 0, borderRadius: 5, background: ZONE_FILL[z.zone - 1] }} />
            </span>
          </li>
        ))}
      </ul>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.text }}>{easySentence(view)}</p>
      {isNum(thresholdHr) && thresholdHr > 0 && (
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: T.muted, fontVariantNumeric: T.nums }}>
          The zones come from your threshold heart rate of {Math.round(thresholdHr)} bpm: the heart rate you can hold for about an hour of hard running.
        </p>
      )}
    </div>
  );
}

function optionText(run: OsRunDetail, today: string): string {
  const ago = agoText(run.date, today);
  const day = ago === 'today' ? 'Today' : ago === 'yesterday' ? 'Yesterday' : longDay(run.date);
  return `${day} · ${fmtMi(run.mi)} mi${run.title ? ` · ${run.title}` : ''}`;
}

export default function RunDetailCard({ details, loading, today }: { details: OsRunDetails | undefined; loading: boolean; today: string }) {
  const selectId = useId();
  const runs = detailRuns(details);
  const [pickedId, setPickedId] = useState<string | null>(null);
  // The pick is kept by id. With no pick, or a pick that left the list, the card shows the newest run.
  const run = runs.find((r) => r.id === pickedId) ?? runs[0];
  const stopped = details?.stopped;
  const pending = Math.max(0, Math.round(Number(details?.pending) || 0));
  const busy = !stopped && (loading || pending > 0);
  const thresholdHr = details?.thresholdHr;

  let status: string | null = null;
  if (!run) {
    if (stopped === 'no-strava') status = 'Strava is not connected. Connect Strava under Connections, and your last run shows up here.';
    else if (stopped === 'denied') status = 'Strava refused the request. Connect Strava again under Connections.';
    else if (stopped === 'limit') status = "Strava's hourly limit is reached. Try again in an hour.";
    else if (stopped === 'error') status = 'Strava did not answer. Try again in a few minutes.';
    else if (busy) status = 'Reading your last run from Strava...';
    else if (!details) status = 'Your last run is not loaded yet. Sync Strava to fill this.';
    else status = 'No run with mile splits yet. Record a run with your watch, sync Strava, and it shows up here.';
  }

  const splits = splitView(run);
  const zones = zoneView(run, thresholdHr);
  const hasThreshold = isNum(thresholdHr) && thresholdHr > 0;

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <h2 style={cardTitle}>LAST RUN</h2>

      {!run ? (
        <p role="status" style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.text }}>
          {status}
        </p>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.muted }}>How one run went, mile by mile, and how hard your heart worked.</p>

          {runs.length > 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor={selectId} style={{ fontSize: 12, color: T.muted }}>
                Run to show (the newest {runs.length})
              </label>
              <select
                id={selectId}
                className="os-rundetail-select"
                value={run.id}
                onChange={(e) => setPickedId(e.target.value)}
                style={{
                  minHeight: T.tap,
                  width: '100%',
                  minWidth: 0,
                  padding: '0 10px',
                  borderRadius: T.radiusSm,
                  border: `1px solid ${T.lineField}`,
                  background: T.bg,
                  color: T.text,
                  fontFamily: T.body,
                  fontSize: 16,
                }}
              >
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {optionText(r, today)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <p style={{ margin: 0, fontSize: 17, fontWeight: 700, overflowWrap: 'anywhere' }}>{run.title || 'Run'}</p>
            <p style={{ margin: 0, fontSize: 14, color: T.muted, fontVariantNumeric: T.nums }}>
              {longDay(run.date)}
              {agoText(run.date, today) ? ` (${agoText(run.date, today)})` : ''} · {runSummary(run)}
            </p>
          </div>

          {splits.bars.length > 0 ? (
            <Splits view={splits} />
          ) : (
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: T.muted }}>This run has no distance data from Strava, so there are no mile splits.</p>
          )}

          {zones ? (
            <Zones view={zones} thresholdHr={thresholdHr} />
          ) : (
            <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: hasThreshold ? T.subtle : T.orangeTint, fontSize: 14, lineHeight: 1.45, color: T.text }}>
              {hasThreshold
                ? 'This run has no heart rate, so there is no time in zones. Wear your watch or a chest strap to see it.'
                : 'Heart rate zones need a threshold heart rate from Garmin. Connect Garmin under Connections to see your time in each zone.'}
            </p>
          )}

          {busy && (
            <p role="status" style={{ margin: 0, fontSize: 12, color: T.muted }}>
              Reading more runs from Strava...
            </p>
          )}
        </>
      )}
    </section>
  );
}
