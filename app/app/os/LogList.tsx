'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { GymLevel, OsLogResponse, TrainingEntry } from '@/lib/os-types';
import { stravaActivityLabel } from '@/lib/strava';
import GymWorkout from './GymWorkout';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const NUMS = 'lining-nums tabular-nums';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const KIND_COLORS: Record<TrainingEntry['kind'], string> = {
  run: '#e85d04',
  gym: '#3987e5',
  strength: '#22c55e',
  ride: '#a3a3a3',
  walk: '#a3a3a3',
  other: '#a3a3a3',
};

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

function Badge({ children, color }: { children: string; color: string }) {
  return (
    <span style={{ padding: '2px 7px', borderRadius: 999, border: `1px solid ${color}`, color, fontSize: '0.7rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
      {children}
    </span>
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '4px 0 14px' }}>
      {gym && <GymWorkout gymClass={gym} level={level} compact />}
      {strength && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {strength.rows.map((row, i) => (
            <p key={i} style={{ margin: 0, fontSize: '0.9rem', overflowWrap: 'anywhere' }}>
              <span style={{ fontWeight: 600 }}>{row.name}</span>
              {row.text && <span style={{ color: '#a3a3a3', fontVariantNumeric: NUMS }}> · {row.text}</span>}
            </p>
          ))}
          {strength.volumeLb > 0 && (
            <p style={{ margin: 0, color: '#a3a3a3', fontSize: '0.85rem', fontVariantNumeric: NUMS }}>
              {Math.round(strength.volumeLb).toLocaleString('en-US')} lb lifted
            </p>
          )}
          {strength.notes && <p style={{ margin: 0, color: '#a3a3a3', fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>{strength.notes}</p>}
        </div>
      )}
      {strava && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {facts.length > 0 && <p style={{ margin: 0, color: '#a3a3a3', fontSize: '0.85rem', fontVariantNumeric: NUMS }}>{facts.join(' · ')}</p>}
          <a
            href={`https://www.strava.com/activities/${strava.id}`}
            target="_blank"
            rel="noreferrer"
            style={{ color: '#e85d04', fontSize: '0.88rem', alignSelf: 'flex-start', padding: '8px 0' }}
          >
            View on Strava
          </a>
        </div>
      )}
      {gym && strava && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <span style={{ color: '#737373', fontSize: '0.8rem' }}>
            Merged with Strava &ldquo;{strava.name}&rdquo;.
          </span>
          <button
            type="button"
            className="os-secondary"
            disabled={splitting}
            onClick={onSplit}
            style={{
              minHeight: 40,
              padding: '0 14px',
              borderRadius: 8,
              border: '1px solid #525252',
              background: 'transparent',
              color: '#f5f5f5',
              fontSize: '0.85rem',
              cursor: splitting ? 'default' : 'pointer',
              opacity: splitting ? 0.6 : 1,
            }}
          >
            {splitting ? 'Working…' : 'Not the same session'}
          </button>
        </div>
      )}
      {!gym && !strength && !strava && <p style={{ margin: 0, color: '#a3a3a3', fontSize: '0.85rem' }}>No more details.</p>}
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
    <section style={{ background: '#141414', border: '1px solid #262626', borderRadius: 8, padding: '1rem', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <style>{`
        .os-log-row:hover { background: rgba(255, 255, 255, 0.04); }
        .os-secondary:hover:not(:disabled) { border-color: #a3a3a3; }
      `}</style>
      <h2 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontWeight: 400, fontSize: '1.4rem', letterSpacing: '0.03em' }}>TRAINING LOG</h2>
      {entries.length === 0 && (
        <p style={{ margin: 0, color: '#a3a3a3', fontSize: '0.92rem' }}>
          Nothing logged in the last four weeks. Sync to pull in your runs and classes.
        </p>
      )}
      {groups.map((group) => (
        <div key={group.week}>
          <h3 style={{ margin: '0 0 4px', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', color: '#737373', textTransform: 'uppercase' }}>
            Week of {monthDay(group.week)}
          </h3>
          {group.items.map((entry) => {
            const isOpen = open === entry.id;
            const numbers: string[] = [];
            if (entry.durationSec) numbers.push(duration(entry.durationSec));
            if (entry.distanceMi) numbers.push(`${entry.distanceMi.toFixed(1)} mi`);
            if (entry.avgHr) numbers.push(`avg HR ${Math.round(entry.avgHr)}`);
            if (entry.calories) numbers.push(`${Math.round(entry.calories)} kcal`);
            return (
              <div key={entry.id} style={{ borderTop: '1px solid #262626' }}>
                <button
                  type="button"
                  className="os-log-row"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : entry.id)}
                  style={{
                    width: '100%',
                    minHeight: 44,
                    padding: '10px 4px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    background: 'transparent',
                    border: 'none',
                    borderRadius: 6,
                    color: '#f5f5f5',
                    textAlign: 'left',
                    font: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px' }}>
                    <span style={{ color: '#a3a3a3', fontSize: '0.8rem', fontVariantNumeric: NUMS }}>
                      {dayLabel(entry.date)}
                      {entry.startLocal ? ` · ${clock(entry.startLocal)}` : ''}
                    </span>
                    <Badge color={KIND_COLORS[entry.kind]}>{kindLabel(entry)}</Badge>
                  </span>
                  <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{entry.title}</span>
                  {numbers.length > 0 && (
                    <span style={{ color: '#a3a3a3', fontSize: '0.85rem', fontVariantNumeric: NUMS }}>{numbers.join(' · ')}</span>
                  )}
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px', color: '#737373', fontSize: '0.75rem' }}>
                    <span>{sourceLabel(entry)}</span>
                    {entry.match && <span>· matched by {entry.match}</span>}
                    <span aria-hidden="true" style={{ marginLeft: 'auto' }}>
                      {isOpen ? '▴' : '▾'}
                    </span>
                  </span>
                </button>
                {isOpen && <Detail entry={entry} level={level} onSplit={() => split(entry)} splitting={splitting === entry.id} />}
              </div>
            );
          })}
        </div>
      ))}
      {error && (
        <p role="alert" style={{ margin: 0, color: '#f87171', fontSize: '0.9rem' }}>
          {error}
        </p>
      )}
      {nextBefore !== null && (
        <button
          type="button"
          className="os-secondary"
          disabled={loading}
          onClick={loadMore}
          style={{
            minHeight: 44,
            borderRadius: 8,
            border: '1px solid #525252',
            background: 'transparent',
            color: '#f5f5f5',
            fontSize: '0.92rem',
            fontWeight: 600,
            cursor: loading ? 'default' : 'pointer',
            opacity: loading ? 0.6 : 1,
          }}
        >
          {loading ? 'Working…' : 'Load more'}
        </button>
      )}
      {nextBefore === null && entries.length > 0 && (
        <p style={{ margin: 0, color: '#737373', fontSize: '0.8rem', textAlign: 'center' }}>That&apos;s everything in your log.</p>
      )}
    </section>
  );
}
