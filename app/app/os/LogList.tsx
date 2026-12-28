'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { GymLevel, OsLogResponse, TrainingEntry } from '@/lib/os-types';
import { entryLegLoad } from '@/lib/gym';
import { stravaActivityLabel } from '@/lib/strava';
import GymWorkout from './GymWorkout';
import { T, buttonSecondary, card, cardTitle, eyebrow } from './theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type Pill = { background: string; color: string };
const PILL_QUIET: Pill = { background: T.subtle, color: T.muted };
const KIND_PILL: Record<TrainingEntry['kind'], Pill> = {
  run: { background: T.orangeTint, color: T.orangeText },
  gym: { background: T.greenTint, color: T.greenText },
  strength: PILL_QUIET,
  yoga: PILL_QUIET,
  ride: PILL_QUIET,
  walk: PILL_QUIET,
  other: PILL_QUIET,
};

const mutedText = { margin: 0, color: T.muted, fontSize: 14 } as const;
const secondary = { ...buttonSecondary, fontFamily: 'inherit' } as const;

function utcDate(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

/** The Monday of the week of this day, YYYY-MM-DD. */
function mondayOf(ymd: string): string {
  const date = utcDate(ymd);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function monthDay(ymd: string): string {
  const date = utcDate(ymd);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

function dayLabel(ymd: string): string {
  return `${DAYS[utcDate(ymd).getUTCDay()]}, ${monthDay(ymd)}`;
}

function clock(hm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm);
  if (!m) return hm;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

function duration(sec: number): string {
  const min = Math.round(sec / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

function kindLabel(entry: TrainingEntry): string {
  switch (entry.kind) {
    case 'run':
      return 'Run';
    case 'gym':
      return 'Gym';
    case 'strength':
      return 'Strength';
    case 'ride':
      return 'Ride';
    case 'walk':
      return 'Walk';
    default:
      return entry.strava ? stravaActivityLabel({ sport_type: entry.strava.sportType, type: entry.strava.sportType }) : 'Activity';
  }
}

function sourceLabel(entry: TrainingEntry): string {
  const names = { gym: 'StreamFit', strava: 'Strava', strength: 'App' } as const;
  return entry.sources.map((s) => names[s]).join(' + ');
}

function Badge({ children, pill }: { children: string; pill: Pill }) {
  return <span style={{ ...pill, padding: '3px 10px', borderRadius: T.radius, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>{children}</span>;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" width={16} height={16} viewBox="0 0 16 16" fill="none" stroke={T.muted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 'auto', flexShrink: 0 }}>
      <path d={open ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} />
    </svg>
  );
}

function Detail({ entry, level, onSplit, splitting }: { entry: TrainingEntry; level: GymLevel; onSplit: () => void; splitting: boolean }) {
  const { gym, strava, strength } = entry;
  const facts: string[] = [];
  if (strava) {
    if (strava.movingSec) facts.push(`${duration(strava.movingSec)} moving`);
    if (strava.elevationFt) facts.push(`${Math.round(strava.elevationFt).toLocaleString('en-US')} ft climb`);
    if (strava.maxHr) facts.push(`max HR ${Math.round(strava.maxHr)}`);
    if (strava.sufferScore) facts.push(`relative effort ${Math.round(strava.sufferScore)}`);
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, margin: '0 0 14px', padding: 14, background: T.subtle, borderRadius: T.radiusSm }}>
      {gym && <GymWorkout gymClass={gym} level={level} compact />}
      {strength && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {strength.rows.map((row, i) => (
            <p key={i} style={{ margin: 0, fontSize: 14, overflowWrap: 'anywhere' }}>
              <span style={{ fontWeight: 700 }}>{row.name}</span>
              {row.text && <span style={{ color: T.muted, fontVariantNumeric: T.nums }}> · {row.text}</span>}
            </p>
          ))}
          {strength.volumeLb > 0 && (
            <p style={{ ...mutedText, fontVariantNumeric: T.nums }}>{Math.round(strength.volumeLb).toLocaleString('en-US')} lb lifted</p>
          )}
          {strength.notes && <p style={{ ...mutedText, whiteSpace: 'pre-wrap' }}>{strength.notes}</p>}
        </div>
      )}
      {strava && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {facts.length > 0 && <p style={{ ...mutedText, fontVariantNumeric: T.nums }}>{facts.join(' · ')}</p>}
          <a
            href={`https://www.strava.com/activities/${strava.id}`}
            target="_blank"
            rel="noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', alignSelf: 'flex-start', minHeight: T.tap, color: T.orangeText, fontSize: 14, fontWeight: 600 }}
          >
            View on Strava
          </a>
        </div>
      )}
      {gym && strava && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <span style={{ color: T.muted, fontSize: 13 }}>Merged with Strava &ldquo;{strava.name}&rdquo;.</span>
          <button type="button" disabled={splitting} onClick={onSplit} style={{ ...secondary, cursor: splitting ? 'default' : 'pointer', opacity: splitting ? 0.6 : 1 }}>
            {splitting ? 'Working…' : 'Not the same session'}
          </button>
        </div>
      )}
      {!gym && !strength && !strava && <p style={mutedText}>No more details.</p>}
    </div>
  );
}

export default function LogList({ initial, today, level }: { initial: TrainingEntry[]; today: string; level: GymLevel }) {
  const router = useRouter();
  const [seen, setSeen] = useState(initial);
  const [more, setMore] = useState<TrainingEntry[]>([]);
  // undefined: no page loaded yet. null: the server has no older entries.
  const [nextBefore, setNextBefore] = useState<string | null | undefined>(undefined);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [splitting, setSplitting] = useState<string | null>(null);
  const [error, setError] = useState('');

  // A new snapshot from the server can change the merge, so the loaded pages start again.
  if (seen !== initial) {
    setSeen(initial);
    setMore([]);
    setNextBefore(undefined);
  }

  const ids = new Set(initial.map((e) => e.id));
  const entries = [...initial, ...more.filter((e) => !ids.has(e.id))];

  const groups: { week: string; items: TrainingEntry[] }[] = [];
  for (const entry of entries) {
    const week = mondayOf(entry.date);
    const last = groups[groups.length - 1];
    if (last && last.week === week) last.items.push(entry);
    else groups.push({ week, items: [entry] });
  }

  async function loadMore() {
    const before = nextBefore ?? (entries.length > 0 ? entries[entries.length - 1].date : today);
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/os/log?before=${encodeURIComponent(before)}`);
      const data = (await res.json().catch(() => null)) as (OsLogResponse & { error?: string }) | null;
      if (!res.ok || !data || !Array.isArray(data.entries)) {
        setError(data?.error || 'Could not load older entries. Try again.');
      } else {
        const page = data.entries;
        setMore((prev) => {
          const have = new Set(prev.map((e) => e.id));
          return [...prev, ...page.filter((e) => !have.has(e.id))];
        });
        setNextBefore(data.nextBefore ?? null);
      }
    } catch {
      setError('Could not load older entries. Try again.');
    }
    setLoading(false);
  }

  async function split(entry: TrainingEntry) {
    if (!entry.gym || !entry.strava) return;
    setSplitting(entry.id);
    setError('');
    try {
      const res = await fetch('/api/os/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'split', gymId: entry.gym.id, stravaId: entry.strava.id }),
      });
      if (res.ok) {
        setOpen(null);
        router.refresh();
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error || 'Could not split this entry. Try again.');
      }
    } catch {
      setError('Could not split this entry. Try again.');
    }
    setSplitting(null);
  }

  return (
    <section style={{ ...card, color: T.text, fontFamily: T.body, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={cardTitle}>TRAINING LOG</h2>
      {entries.length === 0 && <p style={mutedText}>Nothing logged in the last four weeks. Sync to pull in your runs and classes.</p>}
      {groups.map((group) => (
        <div key={group.week}>
          <h3 style={{ ...eyebrow, margin: 0, paddingBottom: 6, borderBottom: `1px solid ${T.line}` }}>Week of {monthDay(group.week)}</h3>
          {group.items.map((entry) => {
            const isOpen = open === entry.id;
            const numbers: string[] = [];
            if (entry.durationSec) numbers.push(duration(entry.durationSec));
            if (entry.distanceMi) numbers.push(`${entry.distanceMi.toFixed(1)} mi`);
            if (entry.avgHr) numbers.push(`avg HR ${Math.round(entry.avgHr)}`);
            if (entry.calories) numbers.push(`${Math.round(entry.calories)} kcal`);
            return (
              <div key={entry.id} style={{ borderBottom: `1px solid ${T.line}` }}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : entry.id)}
                  style={{
                    width: '100%',
                    minHeight: T.tap,
                    padding: '12px 0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    background: T.bg,
                    border: 0,
                    color: T.text,
                    textAlign: 'left',
                    font: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px' }}>
                    <Badge pill={KIND_PILL[entry.kind]}>{kindLabel(entry)}</Badge>
                    {!entry.gym && entryLegLoad(entry, level) === 'heavy' && <Badge pill={{ background: T.orangeTint, color: T.orangeText }}>Legs heavy</Badge>}
                    <span style={{ color: T.muted, fontSize: 13, fontVariantNumeric: T.nums }}>
                      {dayLabel(entry.date)}
                      {entry.startLocal ? ` · ${clock(entry.startLocal)}` : ''}
                    </span>
                    <Chevron open={isOpen} />
                  </span>
                  <span style={{ fontSize: 15, fontWeight: 700, overflowWrap: 'anywhere' }}>{entry.title}</span>
                  {!entry.gym && entry.strava?.note && <span style={{ color: T.text, fontSize: 14, overflowWrap: 'anywhere' }}>{entry.strava.note}</span>}
                  {numbers.length > 0 && <span style={{ color: T.muted, fontSize: 14, fontVariantNumeric: T.nums }}>{numbers.join(' · ')}</span>}
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px', color: T.muted, fontSize: 12 }}>
                    <span>{sourceLabel(entry)}</span>
                    {entry.match && <span>· matched by {entry.match}</span>}
                  </span>
                </button>
                {isOpen && <Detail entry={entry} level={level} onSplit={() => split(entry)} splitting={splitting === entry.id} />}
              </div>
            );
          })}
        </div>
      ))}
      {error && (
        <p role="alert" style={{ margin: 0, color: T.redText, fontSize: 14 }}>
          {error}
        </p>
      )}
      {nextBefore !== null && (
        <button type="button" disabled={loading} onClick={loadMore} style={{ ...secondary, cursor: loading ? 'default' : 'pointer', opacity: loading ? 0.6 : 1 }}>
          {loading ? 'Working…' : 'Load more'}
        </button>
      )}
      {nextBefore === null && entries.length > 0 && <p style={{ margin: 0, color: T.muted, fontSize: 13, textAlign: 'center' }}>That&apos;s everything in your log.</p>}
    </section>
  );
}
