'use client';

import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import type { OsPlanInfo, WeekLoad } from '@/lib/os-types';
import { T, buttonPrimary, buttonSecondary, card, cardTitle } from './theme';

const muted: CSSProperties = { margin: 0, color: T.muted, fontSize: 14 };
const label: CSSProperties = { fontSize: 13, fontWeight: 700, letterSpacing: '0.06em', color: T.muted };
const field: CSSProperties = { minHeight: T.tap, padding: '10px 12px', borderRadius: T.radiusSm, border: `1px solid ${T.lineField}`, background: T.bg, color: T.text, fontSize: 16, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' };
const linkButton: CSSProperties = { ...buttonPrimary, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' };

/** A value of this device. The catch is for a browser with storage off. */
function readLocal(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The value stays for this visit only.
  }
}

/** The Packing tab: for an athlete who trains for an ultra. The tool has its own page, with the list kept on the device. */
export function PackingPanel({ plan }: { plan: OsPlanInfo }) {
  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 style={cardTitle}>PACKING LIST</h2>
      <p style={{ margin: 0, fontSize: 19, lineHeight: 1.3, fontWeight: 700, overflowWrap: 'anywhere' }}>{plan.raceName}</p>
      <p style={muted}>
        An ultra is won or lost at the aid stations. The packing tool reads the aid station gaps, the drop bags, the night hours and the expected weather of
        your race, and builds your list.
      </p>
      <ul style={{ margin: 0, paddingLeft: 18, color: T.text, fontSize: 15, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <li>It starts from a stock list</li>
        <li>An AI chat fits it to you</li>
        <li>You download it as a spreadsheet</li>
      </ul>
      <a href="/app/packing" className="os-btn" style={linkButton}>
        Open my packing list
      </a>
      <p style={{ ...muted, fontSize: 13 }}>The list stays on this device.</p>
    </section>
  );
}

/** Visits of the Plan tab before the race course card shows. */
const COURSE_VISITS = 4;

/**
 * After a few visits to the plan, the athlete can see the race in 3D. The card asks for what the course maker
 * needs (the GPX file of the course, and links or notes for the aid stations), makes the page and keeps its link.
 * `active`: the Plan tab is open. A visit counts one time for each load of the page.
 */
export function RaceCourseCard({ plan, active }: { plan: OsPlanInfo; active: boolean }) {
  const visitsKey = `os-plan-visits:${plan.id}`;
  const urlKey = `os-course-url:${plan.id}`;
  const hideKey = `os-course-hide:${plan.id}`;
  const [state, setState] = useState<{ visits: number; url: string; hidden: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => {
    if (!active || state) return;
    const visits = (Number(readLocal(visitsKey)) || 0) + 1;
    writeLocal(visitsKey, String(visits));
    const stored = readLocal(urlKey);
    // Only a page of this site that the course maker made.
    // "Not now" hides the card for the next 6 visits, then it asks one more time.
    const hiddenAt = Number(readLocal(hideKey)) || 0;
    setState({ visits, url: /^\/race\/[A-Za-z0-9_-]+$/.test(stored) ? stored : '', hidden: hiddenAt > 0 && visits < hiddenAt + 6 });
  }, [active, state, visitsKey, urlKey, hideKey]);

  if (!state) return null;
  if (!state.url && (state.hidden || state.visits < COURSE_VISITS)) return null;

  async function make(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (working) return;
    setError('');
    const form = new FormData(e.currentTarget);
    // The course maker needs the aid stations from one source: a race page or the notes.
    if (!String(form.get('urls') ?? '').trim() && !String(form.get('notes') ?? '').trim()) {
      setError('Add a race page link, or type the aid stations in the notes.');
      return;
    }
    setWorking(true);
    try {
      const res = await fetch('/api/course', { method: 'POST', body: form });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string; warnings?: string[] };
      // A 503 names a setting of the site: that text is for the owner of the site, not for an athlete.
      if (res.status === 503) setError('The course maker is not available now. Try again later.');
      else if (!res.ok || !data.url || !/^\/race\/[A-Za-z0-9_-]+$/.test(data.url)) setError(data.error || 'The course page was not made. Try again.');
      else {
        writeLocal(urlKey, data.url);
        setWarnings(Array.isArray(data.warnings) ? data.warnings.slice(0, 6) : []);
        setState((s) => (s ? { ...s, url: data.url as string } : s));
        setOpen(false);
      }
    } catch {
      setError('The course page was not made. Check your connection and try again.');
    }
    setWorking(false);
  }

  if (state.url) {
    return (
      <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={cardTitle}>YOUR RACE IN 3D</h2>
        <p style={muted}>The course of {plan.raceName}, with its climbs and aid stations.</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <a href={state.url} className="os-btn" style={linkButton}>
            Open the 3D course
          </a>
          <button
            type="button"
            className="os-btn"
            onClick={() => {
              // The link goes, and the form opens for a new course.
              writeLocal(urlKey, '');
              setWarnings([]);
              setState((s) => (s ? { ...s, url: '', hidden: false, visits: Math.max(s.visits, COURSE_VISITS) } : s));
              setOpen(true);
            }}
            style={buttonSecondary}
          >
            Make it again
          </button>
        </div>
        {warnings.length > 0 && (
          <div style={{ fontSize: 13, color: T.muted }}>
            <strong style={{ color: T.text }}>Check these on the page:</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );
  }

  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 style={cardTitle}>SEE YOUR RACE IN 3D?</h2>
      <p style={muted}>
        You look at this plan often. Want to see what it builds to? Give us the course of {plan.raceName} and we draw it in 3D: every climb and every aid
        station.
      </p>
      {!open ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="os-btn" onClick={() => setOpen(true)} style={buttonPrimary}>
            Yes, show me
          </button>
          <button
            type="button"
            className="os-btn"
            onClick={() => {
              writeLocal(hideKey, String(state.visits));
              setState((s) => (s ? { ...s, hidden: true } : s));
            }}
            style={buttonSecondary}
          >
            Not now
          </button>
        </div>
      ) : (
        <form onSubmit={make} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* The name and the distance tell the course maker which race of the event this is. */}
          <input type="hidden" name="race" value={`${plan.raceName} ${plan.distance ?? ''}`.trim().slice(0, 120)} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="os-course-gpx" style={label}>THE GPX FILE OF THE COURSE</label>
            <input id="os-course-gpx" name="gpx" type="file" accept=".gpx,application/gpx+xml" required style={field} />
            <span style={{ fontSize: 13, color: T.muted }}>Most race sites have it on the course page. 4 MB at most.</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="os-course-urls" style={label}>RACE PAGES</label>
            <textarea id="os-course-urls" name="urls" rows={2} placeholder="https://… one link on each line" style={{ ...field, resize: 'vertical' }} />
            <span style={{ fontSize: 13, color: T.muted }}>The aid station page and the runner guide. We read the stations, cutoffs and drop bags from them. Give a link here, or type the stations below.</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="os-course-notes" style={label}>OR TYPE THE AID STATIONS</label>
            <textarea id="os-course-notes" name="notes" rows={3} maxLength={8000} placeholder="Station names with their mile marks, start time, cutoff" style={{ ...field, resize: 'vertical' }} />
          </div>
          {error && (
            <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
              {error}
            </p>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="submit" className="os-btn" disabled={working} style={{ ...buttonPrimary, opacity: working ? 0.6 : 1 }}>
              {working ? 'Drawing your course…' : 'Draw my course'}
            </button>
            <button type="button" className="os-btn" disabled={working} onClick={() => setOpen(false)} style={buttonSecondary}>
              Cancel
            </button>
          </div>
          {working && (
            <p role="status" style={muted}>
              This takes up to a minute. Keep this page open.
            </p>
          )}
        </form>
      )}
    </section>
  );
}

function hours(sec: number): string {
  const min = Math.round(sec / 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}

/** The words of a week for a share: the numbers that the Today page shows, in one short text. */
export function weekShareText(load: WeekLoad | undefined, goalText: string | undefined, raceName: string | undefined): string {
  const parts: string[] = [];
  const miles = load?.runMi ?? 0;
  parts.push(goalText ? `${miles.toFixed(1)} of ${goalText} run` : `${miles.toFixed(1)} mi run`);
  if (load?.gymSessions) parts.push(`${load.gymSessions} gym ${load.gymSessions === 1 ? 'class' : 'classes'}`);
  if (load?.strengthSessions) parts.push(`${load.strengthSessions} strength ${load.strengthSessions === 1 ? 'session' : 'sessions'}`);
  if (load?.totalSec) parts.push(`${hours(load.totalSec)} of training`);
  return `My week so far: ${parts.join(', ')}.${raceName ? ` Training for ${raceName}.` : ''}`;
}

/** Share the week: the phone's share sheet when it has one, else a copy to the clipboard. The link opens the weekly recap tool, which makes a picture of a week from its own Strava connection. */
export function ShareWeekCard({ load, goalText, raceName }: { load: WeekLoad | undefined; goalText?: string; raceName?: string }) {
  const [note, setNote] = useState('');
  const text = weekShareText(load, goalText, raceName);

  async function share() {
    setNote('');
    try {
      // The text only: the app has no public page of this athlete's week to link to.
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'My training week', text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNote('Copied. Paste it where you want to share it.');
    } catch (e) {
      // A closed share sheet is not an error.
      if ((e as { name?: string } | null)?.name !== 'AbortError') setNote('The share did not open. Select the text above and copy it.');
    }
  }

  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 style={cardTitle}>SHARE YOUR WEEK</h2>
      <p style={{ margin: 0, padding: '10px 12px', borderRadius: T.radiusSm, background: T.subtle, fontSize: 15, overflowWrap: 'anywhere', fontVariantNumeric: T.nums }}>{text}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px' }}>
        <button type="button" className="os-btn" onClick={() => void share()} style={buttonPrimary}>
          Share
        </button>
        <a href="/app/weekly" style={{ display: 'inline-flex', alignItems: 'center', minHeight: T.tap, color: T.orangeText, fontSize: 15, fontWeight: 600, textUnderlineOffset: 3 }}>
          Make a weekly recap card
        </a>
      </div>
      {note && (
        <p role="status" style={muted}>
          {note}
        </p>
      )}
    </section>
  );
}
