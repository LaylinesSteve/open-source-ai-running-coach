'use client';

import type { LoadSnapshot } from '@/lib/load-types';
import type { TodayNotes } from '@/lib/os-types';
import { formatSleep } from '@/lib/recovery';
import type { RecoveryDay, RecoveryDaytime, RecoveryLevel, RecoverySignal, RecoverySnapshot } from '@/lib/recovery-types';
import { formLevel, formState, loadReady } from './load-view';

import { LEVEL_COLOR, T, buttonSecondary, card, cardTitle, eyebrow } from './theme';

const numeric = { fontVariantNumeric: T.nums } as const;

const LEVEL_WORD: Record<RecoveryLevel, string> = {
  green: 'Ready',
  amber: 'Go easier',
  red: 'Recover',
  unknown: 'No watch data',
};
/** The level of one signal in a word, so the color is not the only sign. */
const SIGNAL_WORD: Record<RecoveryLevel, string> = {
  green: 'good',
  amber: 'take care',
  red: 'warning',
  unknown: '',
};

const CHIPS: { key: RecoverySignal['key']; label: string }[] = [
  { key: 'hrv', label: 'HRV' },
  { key: 'sleep', label: 'Sleep' },
  { key: 'bodyBattery', label: 'Body Battery' },
  { key: 'restingHr', label: 'Resting HR' },
];

const FIELDS: { key: 'run' | 'gym' | 'done' | 'recovery' | 'fuel' | 'watch'; label: string }[] = [
  { key: 'run', label: 'Run' },
  { key: 'gym', label: 'Gym' },
  { key: 'done', label: 'Also done' },
  { key: 'recovery', label: 'Recovery' },
  { key: 'fuel', label: 'Fuel' },
  { key: 'watch', label: 'Watch for' },
];

const TREND_DAYS = 7;
const BAR_MAX_PX = 36;

// Date math and labels in UTC, so the server and the browser give the same text.
function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dayLabel(ymd: string, long: boolean): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  return long
    ? d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
    : d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

interface Trend {
  title: string;
  /** One slot for each of the last 7 days, oldest first. null: no value that day. */
  slots: { date: string; value: number | null; text: string }[];
  max: number;
}

/** HRV when two or more nights have it, else sleep. null when neither has two values. */
function trendOf(recent: RecoveryDay[], today: string): Trend | null {
  const byDate = new Map(recent.map((d) => [d.date, d]));
  const dates = Array.from({ length: TREND_DAYS }, (_, i) => addDays(today, i - (TREND_DAYS - 1)));
  const build = (title: string, read: (d: RecoveryDay) => number | undefined, show: (v: number) => string): Trend | null => {
    const slots = dates.map((date) => {
      const row = byDate.get(date);
      const raw = row ? read(row) : undefined;
      const value = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null;
      return { date, value, text: value === null ? 'no data' : show(value) };
    });
    const values = slots.map((s) => s.value).filter((v): v is number => v !== null);
    return values.length >= 2 ? { title, slots, max: Math.max(...values) } : null;
  };
  return (
    build('HRV, 7 days', (d) => d.hrv?.lastNightAvg, (v) => `${Math.round(v)} ms`) ??
    build('Sleep, 7 days', (d) => d.sleep?.seconds, (v) => formatSleep(v))
  );
}

interface Chip {
  key: string;
  label: string;
  value: string;
  compare?: string;
  level: RecoveryLevel;
}

/** The Form chip: the training-load model's form for today. null when there is no load data. */
function formChip(training: LoadSnapshot | null): Chip | null {
  if (!training) return null;
  if (!loadReady(training)) return { key: 'form', label: 'Form', value: '–', compare: 'needs more history', level: 'unknown' };
  return {
    key: 'form',
    label: 'Form',
    // "0", not "-0".
    value: String(Math.round(training.form) || 0),
    compare: formState(training.form),
    level: formLevel(training.form),
  };
}

/** The signals as compact blocks: two in a row on a phone, more on a wide screen, so the compare text fits on one or two lines. */
function ChipList({ chips }: { chips: Chip[] }) {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))', gap: '14px 12px' }}>
      {chips.map(({ key, label, value, compare, level }) => {
        const color = LEVEL_COLOR[level] ?? LEVEL_COLOR.unknown;
        const word = SIGNAL_WORD[level] ?? '';
        return (
          <li key={key} style={{ display: 'flex', flexDirection: 'column', minWidth: 0, borderTop: `3px solid ${color.fill}`, paddingTop: 8 }}>
            <span style={{ color: T.muted, fontSize: 12, overflowWrap: 'anywhere' }}>{label}</span>
            <span style={{ fontWeight: 700, fontSize: 17, lineHeight: 1.3, overflowWrap: 'anywhere', ...numeric }}>{value}</span>
            {word && <span style={{ color: color.text, fontSize: 12, fontWeight: 600 }}>{word}</span>}
            {compare && <span style={{ color: T.muted, fontSize: 12, lineHeight: 1.35, overflowWrap: 'anywhere', ...numeric }}>{compare}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** What the recovery data gives the card: the level, the signals and the 7-day trend. */
function readRecovery(recovery: RecoverySnapshot, training: LoadSnapshot | null, today: string) {
  const assessment = recovery.assessment;
  const hasReading = !!assessment && assessment.signals.length > 0;
  const level: RecoveryLevel = hasReading ? assessment.level : 'unknown';
  const chips: Chip[] = CHIPS.flatMap((chip) => {
    const signal = assessment?.signals.find((sig) => sig.key === chip.key);
    return signal ? [{ key: chip.key, label: chip.label, value: signal.value, compare: signal.compare, level: signal.level }] : [];
  });
  // Form comes from the training-load model, not from the watch. It sits here because it answers the same question.
  const form = formChip(training);
  if (form) chips.push(form);
  const trend = trendOf(Array.isArray(recovery.recent) ? recovery.recent : [], today);
  // Daytime data only (no sleep, no HRV): the card shows yesterday's values with no level.
  const daytime = (assessment?.noNightData || !hasReading) && recovery.daytime ? recovery.daytime : null;
  // Only the "daytime data only" state can say that the watch sends no night data. With no reading for another reason
  // (no sync, a failed sync), the strip shows the last complete day and the sync hint stays.
  const noNight = !!assessment?.noNightData && !!daytime;
  return { level, chips, trend, hasReading, daytime, noNight, staleDate: hasReading && assessment.stale ? assessment.date : null };
}

interface Tile {
  key: string;
  label: string;
  value: string;
  compare?: string;
}

function daytimeTiles(d: RecoveryDaytime): Tile[] {
  const tiles: Tile[] = [];
  if (d.restingHr !== undefined) tiles.push({ key: 'restingHr', label: 'Resting HR', value: `${d.restingHr} bpm`, compare: d.restingHrCompare });
  if (d.stressAvg !== undefined) tiles.push({ key: 'stress', label: 'Stress', value: String(d.stressAvg), compare: 'day average, 0-100' });
  const { bodyBatteryHigh: high, bodyBatteryLow: low } = d;
  if (high !== undefined && low !== undefined) tiles.push({ key: 'battery', label: 'Body Battery', value: `${low}–${high}`, compare: 'low to high' });
  else if (high !== undefined) tiles.push({ key: 'battery', label: 'Body Battery', value: String(high), compare: 'high of the day' });
  else if (low !== undefined) tiles.push({ key: 'battery', label: 'Body Battery', value: String(low), compare: 'low of the day' });
  return tiles;
}

/** Resting heart rate of the 7 days that end on the daytime day. null when fewer than two days have a value. */
function restingTrend(d: RecoveryDaytime): Trend | null {
  const byDate = new Map((Array.isArray(d.restingHrTrend) ? d.restingHrTrend : []).map((p) => [p.date, p.value]));
  const slots = Array.from({ length: TREND_DAYS }, (_, i) => {
    const date = addDays(d.date, i - (TREND_DAYS - 1));
    const raw = byDate.get(date);
    const value = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null;
    return { date, value, text: value === null ? 'no data' : `${Math.round(value)} bpm` };
  });
  const values = slots.map((slot) => slot.value).filter((v): v is number => v !== null);
  return values.length >= 2 ? { title: 'Resting HR, 7 days', slots, max: Math.max(...values) } : null;
}

/**
 * The daytime values of the newest complete day, with no level: the tiles have a neutral top border and no level word.
 * noNight: the watch sends no sleep or HRV data, so the strip says why there is no level.
 */
function DaytimeStrip({ daytime, today, noNight }: { daytime: RecoveryDaytime; today: string; noNight: boolean }) {
  const tiles = daytimeTiles(daytime);
  const trend = restingTrend(daytime);
  const title = daytime.date === addDays(today, -1) ? 'Yesterday, from your watch' : `${dayLabel(daytime.date, true)}, from your watch`;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <span style={eyebrow}>{title}</span>
      {tiles.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))', gap: '14px 12px' }}>
          {tiles.map(({ key, label, value, compare }) => (
            <li key={key} style={{ display: 'flex', flexDirection: 'column', minWidth: 0, borderTop: `3px solid ${T.line}`, paddingTop: 8 }}>
              <span style={{ color: T.muted, fontSize: 12, overflowWrap: 'anywhere' }}>{label}</span>
              <span style={{ fontWeight: 700, fontSize: 17, lineHeight: 1.3, overflowWrap: 'anywhere', ...numeric }}>{value}</span>
              {compare && <span style={{ color: T.muted, fontSize: 12, lineHeight: 1.35, overflowWrap: 'anywhere', ...numeric }}>{compare}</span>}
            </li>
          ))}
        </ul>
      )}
      {trend && <TrendBars trend={trend} today={daytime.date} />}
      {noNight && (
        <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>
          No sleep or HRV data from your watch, so there is no recovery level. Wear it at night to get one.
        </p>
      )}
    </div>
  );
}

function LevelPill({ level }: { level: RecoveryLevel }) {
  const color = LEVEL_COLOR[level] ?? LEVEL_COLOR.unknown;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flex: 'none', background: color.tint, borderRadius: T.radius, padding: '6px 12px' }}>
      <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: color.fill, flex: 'none' }} />
      <span style={{ fontSize: 13, fontWeight: 700, color: color.text }}>{LEVEL_WORD[level]}</span>
    </span>
  );
}

function TrendBars({ trend, today }: { trend: Trend; today: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={eyebrow}>{trend.title}</span>
      <div
        role="img"
        aria-label={`${trend.title}: ${trend.slots.map((s) => `${dayLabel(s.date, false)} ${s.text}`).join(', ')}`}
        style={{ display: 'flex', alignItems: 'flex-end', gap: 6, maxWidth: 320 }}
      >
        {trend.slots.map((slot) => (
          <div key={slot.date} title={`${dayLabel(slot.date, true)}: ${slot.text}`} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <div style={{ height: BAR_MAX_PX, width: '100%', display: 'flex', alignItems: 'flex-end' }}>
              <div
                style={{
                  width: '100%',
                  height: slot.value === null ? 2 : Math.max(4, Math.round((slot.value / trend.max) * BAR_MAX_PX)),
                  borderRadius: 3,
                  background: slot.value === null ? T.line : slot.date === today ? T.text : T.grey,
                }}
              />
            </div>
            <span style={{ color: slot.date === today ? T.text : T.muted, fontWeight: slot.date === today ? 700 : 400, fontSize: 12 }}>{dayLabel(slot.date, false).slice(0, 2)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function NotesCard({
  notes,
  recovery,
  training,
  today,
  busy,
  disabled,
  error,
  onRefresh,
}: {
  notes: TodayNotes;
  recovery: RecoverySnapshot;
  training: LoadSnapshot | null;
  today: string;
  busy: boolean;
  disabled: boolean;
  error: string;
  onRefresh: () => void;
}) {
  const off = busy || disabled;
  const lines = FIELDS.map((f) => ({ ...f, text: notes[f.key] })).filter((f) => !!f.text);
  const watch = recovery.configured ? readRecovery(recovery, training, today) : null;
  // With no Garmin link there is no recovery level, so the Form block shows alone.
  const formOnly = recovery.configured ? null : formChip(training);
  const chips = watch ? watch.chips : formOnly ? [formOnly] : [];

  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 12px' }}>
        <h2 style={cardTitle}>TODAY&apos;S NOTES</h2>
        {/* Daytime data only: there is no level, so there is no level pill. */}
        {watch && !watch.daytime && <LevelPill level={watch.level} />}
      </div>

      {watch?.staleDate && (
        <p style={{ margin: 0, padding: '8px 12px', borderRadius: T.radiusSm, background: T.orangeTint, color: T.text, fontSize: 13, ...numeric }}>
          Stale: your watch has no night data for today yet. This is {dayLabel(watch.staleDate, true)}.
        </p>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, opacity: busy ? 0.6 : 1 }}>
        {notes.date !== today && <p style={{ margin: 0, color: T.muted, fontSize: 13 }}>Written for {dayLabel(notes.date, true)}</p>}
        <p style={{ margin: 0, fontWeight: 700, fontSize: 19, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{notes.headline}</p>
      </div>

      {watch?.daytime && <DaytimeStrip daytime={watch.daytime} today={today} noNight={watch.noNight} />}

      {chips.length > 0 && <ChipList chips={chips} />}

      {watch && !watch.hasReading && !watch.noNight && (
        <p style={{ margin: 0, color: T.muted, fontSize: 14 }}>
          {recovery.lastError
            ? 'The last Garmin sync did not finish. See Connections.'
            : recovery.sources
              ? 'Sync your watch with Garmin Connect, then select Sync. Connections shows what Garmin answered.'
              : 'Sync your watch with Garmin Connect, then select Sync.'}
        </p>
      )}

      {lines.length > 0 && (
        <dl style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 14, borderTop: `1px solid ${T.line}`, opacity: busy ? 0.6 : 1 }}>
          {lines.map((line) => (
            <div key={line.key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <dt style={eyebrow}>{line.label}</dt>
              <dd style={{ margin: 0, color: T.text, fontSize: 15, overflowWrap: 'anywhere', ...numeric }}>{line.text}</dd>
            </div>
          ))}
        </dl>
      )}

      {watch?.trend && !watch.noNight && <TrendBars trend={watch.trend} today={today} />}

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 12px', paddingTop: 14, borderTop: `1px solid ${T.line}` }}>
        <span
          title={notes.source === 'ai' ? 'Written by the AI coach from your data' : 'Made by fixed rules, with no AI'}
          style={{ padding: '4px 10px', borderRadius: T.radius, background: T.subtle, color: T.muted, fontSize: 12, fontWeight: 700, letterSpacing: '0.04em' }}
        >
          {notes.source === 'ai' ? 'coach' : 'rules'}
        </span>
        <button
          type="button"
          className="os-btn"
          disabled={off}
          onClick={onRefresh}
          style={{ ...buttonSecondary, cursor: off ? 'default' : 'pointer', opacity: off ? 0.6 : 1 }}
        >
          Refresh
        </button>
      </div>

      {busy && (
        <p role="status" style={{ margin: 0, color: T.muted, fontSize: 14 }}>
          Working…
        </p>
      )}
      {error && (
        <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
          {error}
        </p>
      )}
    </section>
  );
}
