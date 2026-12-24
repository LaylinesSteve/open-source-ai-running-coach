'use client';

import type { LoadSnapshot } from '@/lib/load-types';
import type { TodayNotes } from '@/lib/os-types';
import { formatSleep } from '@/lib/recovery';
import type { RecoveryDay, RecoveryLevel, RecoverySignal, RecoverySnapshot } from '@/lib/recovery-types';
import { formLevel, formState, loadReady } from './load-view';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const numeric = { fontVariantNumeric: 'lining-nums tabular-nums' } as const;

const LEVEL_COLOR: Record<RecoveryLevel, string> = {
  green: '#22c55e',
  amber: '#f59e0b',
  red: '#ef4444',
  unknown: '#737373',
};
const LEVEL_WORD: Record<RecoveryLevel, string> = {
  green: 'Ready',
  amber: 'Go easier',
  red: 'Recover',
  unknown: 'No watch data',
};

const CHIPS: { key: RecoverySignal['key']; label: string }[] = [
  { key: 'hrv', label: 'HRV' },
  { key: 'sleep', label: 'Sleep' },
  { key: 'bodyBattery', label: 'Body Battery' },
  { key: 'restingHr', label: 'Resting HR' },
];

const FIELDS: { key: 'run' | 'gym' | 'recovery' | 'fuel' | 'watch'; label: string }[] = [
  { key: 'run', label: 'Run' },
  { key: 'gym', label: 'Gym' },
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

function ChipList({ chips }: { chips: Chip[] }) {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {chips.map(({ key, label, value, compare, level }) => (
        <li
          key={key}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            padding: '6px 10px',
            borderRadius: 8,
            border: '1px solid #262626',
            borderLeft: `3px solid ${LEVEL_COLOR[level] ?? LEVEL_COLOR.unknown}`,
            background: '#0f0f0f',
            minWidth: 0,
          }}
        >
          <span style={{ color: '#737373', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{label}</span>
          <span style={{ fontWeight: 600, fontSize: '0.95rem', ...numeric }}>{value}</span>
          {compare && <span style={{ color: '#a3a3a3', fontSize: '0.75rem', overflowWrap: 'anywhere', ...numeric }}>{compare}</span>}
        </li>
      ))}
    </ul>
  );
}

function RecoveryStrip({ recovery, training, today }: { recovery: RecoverySnapshot; training: LoadSnapshot | null; today: string }) {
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 12, borderBottom: '1px solid #262626' }}>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px' }}>
        <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 999, background: LEVEL_COLOR[level], flex: 'none' }} />
        <span style={{ fontFamily: DISPLAY_FONT, fontSize: '1.5rem', lineHeight: 1, letterSpacing: '0.03em', color: LEVEL_COLOR[level] }}>
          {LEVEL_WORD[level]}
        </span>
        {hasReading && assessment.stale && (
          <span style={{ color: '#f59e0b', fontSize: '0.8rem', ...numeric }}>
            Stale: your watch has no night data for today yet. This is {dayLabel(assessment.date, true)}.
          </span>
        )}
      </div>

      {chips.length > 0 && <ChipList chips={chips} />}

      {trend && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ color: '#737373', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{trend.title}</span>
          <div
            role="img"
            aria-label={`${trend.title}: ${trend.slots.map((s) => `${dayLabel(s.date, false)} ${s.text}`).join(', ')}`}
            style={{ display: 'flex', alignItems: 'flex-end', gap: 6, maxWidth: 280 }}
          >
            {trend.slots.map((slot) => (
              <div key={slot.date} title={`${dayLabel(slot.date, true)}: ${slot.text}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                <div style={{ height: BAR_MAX_PX, width: '100%', display: 'flex', alignItems: 'flex-end' }}>
                  <div
                    style={{
                      width: '100%',
                      height: slot.value === null ? 2 : Math.max(4, Math.round((slot.value / trend.max) * BAR_MAX_PX)),
                      borderRadius: 3,
                      background: slot.value === null ? '#262626' : slot.date === today ? '#f5f5f5' : '#737373',
                    }}
                  />
                </div>
                <span style={{ color: slot.date === today ? '#f5f5f5' : '#737373', fontSize: '0.68rem' }}>{dayLabel(slot.date, false).slice(0, 2)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!hasReading && (
        <p style={{ margin: 0, color: '#a3a3a3', fontSize: '0.85rem' }}>
          {recovery.lastError
            ? 'The last Garmin sync did not finish. See Connections.'
            : recovery.sources
              ? 'Sync your watch with Garmin Connect, then select Sync. Connections shows what Garmin answered.'
              : 'Sync your watch with Garmin Connect, then select Sync.'}
        </p>
      )}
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
  // With no Garmin link there is no recovery strip, so the Form chip shows alone.
  const formOnly = recovery.configured ? null : formChip(training);

  return (
    <section style={{ background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 10px', minWidth: 0 }}>
          <h2 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontWeight: 400, fontSize: '1.4rem', letterSpacing: '0.03em' }}>TODAY&apos;S NOTES</h2>
          <span
            title={notes.source === 'ai' ? 'Written by the AI coach from your data' : 'Made by fixed rules, with no AI'}
            style={{ padding: '2px 8px', borderRadius: 999, border: '1px solid #404040', color: '#a3a3a3', fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.04em' }}
          >
            {notes.source === 'ai' ? 'coach' : 'rules'}
          </span>
        </div>
        <button
          type="button"
          className="os-refresh"
          disabled={off}
          onClick={onRefresh}
          style={{
            minHeight: 40,
            padding: '0 14px',
            borderRadius: 8,
            border: '1px solid #525252',
            background: 'transparent',
            color: '#f5f5f5',
            fontSize: '0.85rem',
            fontWeight: 600,
            cursor: off ? 'default' : 'pointer',
            opacity: off ? 0.6 : 1,
          }}
        >
          Refresh
        </button>
      </div>

      {recovery.configured && <RecoveryStrip recovery={recovery} training={training} today={today} />}
      {formOnly && (
        <div style={{ paddingBottom: 12, borderBottom: '1px solid #262626' }}>
          <ChipList chips={[formOnly]} />
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, opacity: busy ? 0.6 : 1 }}>
        {notes.date !== today && <p style={{ margin: 0, color: '#737373', fontSize: '0.8rem' }}>Written for {dayLabel(notes.date, true)}</p>}
        <p style={{ margin: 0, fontWeight: 600, fontSize: '1.05rem', overflowWrap: 'anywhere' }}>{notes.headline}</p>
        {lines.length > 0 && (
          <dl style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {lines.map((line) => (
              <div key={line.key} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <dt style={{ color: '#737373', fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase' }}>{line.label}</dt>
                <dd style={{ margin: 0, color: '#e5e5e5', fontSize: '0.95rem', overflowWrap: 'anywhere', ...numeric }}>{line.text}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {busy && (
        <p role="status" style={{ margin: 0, color: '#a3a3a3', fontSize: '0.9rem' }}>
          Working…
        </p>
      )}
      {error && (
        <p role="alert" style={{ margin: 0, color: '#f87171', fontSize: '0.9rem' }}>
          {error}
        </p>
      )}
    </section>
  );
}
