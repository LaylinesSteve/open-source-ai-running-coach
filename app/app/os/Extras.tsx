'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { OsPlanInfo, WeekLoad } from '@/lib/os-types';
import type { RaceListItem } from '@/lib/plan-course';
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
      {/* The plan id tells the tool which race this is: it starts with the name, the date and the length of the plan. */}
      <a href={`/app/packing?plan=${encodeURIComponent(plan.id)}`} className="os-btn" style={linkButton}>
        Open my packing list
      </a>
      <p style={{ ...muted, fontSize: 13 }}>
        {plan.courseUrl
          ? 'It starts with your race and its aid stations, drop bags and climb.'
          : 'It starts with your race. Pick your race on the Plan tab, and the list also gets its aid stations and drop bags.'}
      </p>
      <p style={{ ...muted, fontSize: 13 }}>The list stays on this device.</p>
    </section>
  );
}

/** Visits of the Plan tab before the card asks about the race with no match in the list. */
const COURSE_VISITS = 4;

interface RaceAnswer {
  races: RaceListItem[];
  current: RaceListItem | null;
  suggestion: RaceListItem | null;
}

/**
 * The race of the plan, from the race list that every tool shares. The athlete picks their race from the list;
 * a race that is not there is added with the course maker (the GPX file, and links or notes for the aid stations)
 * and goes into the list. The 3D view and the packing list then read that one race.
 * `active`: the Plan tab is open. The list is read, and a visit counts, one time for each load of the page.
 */
export function RaceCourseCard({ plan, active, ultra }: { plan: OsPlanInfo; active: boolean; ultra?: boolean }) {
  const router = useRouter();
  const visitsKey = `os-plan-visits:${plan.id}`;
  const urlKey = `os-course-url:${plan.id}`;
  const hideKey = `os-course-hide:${plan.id}`;
  const [data, setData] = useState<RaceAnswer | null>(null);
  const [visits, setVisits] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [mode, setMode] = useState<'view' | 'pick' | 'add'>('view');
  const [picked, setPicked] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const started = useRef(false);
  /** A course that is made but not on the plan: from an older version, or after a save that failed. */
  const [pending, setPending] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  /** One place for a change of mode: the old error goes with it. */
  const go = (next: 'view' | 'pick' | 'add') => {
    setError('');
    setMode(next);
  };
  // A new mode starts at the title of the card, for a keyboard and a screen reader.
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) title.current?.focus();
  }, [mode]);

  /** Sets the race of the plan. A new course goes into the list on the way. */
  async function link(body: { raceRef: string } | { courseId: string }): Promise<boolean> {
    const res = await fetch('/api/os/plan/race', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    if (!res?.ok) return false;
    const saved = (await res.json().catch(() => null)) as { current?: RaceListItem | null } | null;
    const item = saved?.current;
    if (!item) return false;
    // The answer has the race, so the card needs no second read. A new race also goes into the list of the card.
    setData((d) => ({ races: d && !d.races.some((r) => r.ref === item.ref) ? [...d.races, item] : (d?.races ?? [item]), current: item, suggestion: null }));
    setWarnings([]);
    // The Packing tab and the plan read the race from the page data.
    router.refresh();
    return true;
  }

  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    const count = (Number(readLocal(visitsKey)) || 0) + 1;
    writeLocal(visitsKey, String(count));
    setVisits(count);
    // "Not now" hides the question for the next 6 visits, then it asks one more time.
    const hiddenAt = Number(readLocal(hideKey)) || 0;
    setHidden(hiddenAt > 0 && count < hiddenAt + 6);
    void (async () => {
      const got = (await fetch('/api/os/plan/race').then((r) => (r.ok ? r.json() : null)).catch(() => null)) as RaceAnswer | null;
      if (!got) {
        // The next open of the tab reads the list again.
        started.current = false;
        return;
      }
      setData(got);
      // A course that an older version kept on this device only. The runner says if it goes into the shared list.
      const local = /^\/race\/(u-[a-f0-9]{10})$/.exec(readLocal(urlKey));
      if (!got.current && local) setPending(local[1]);
    })();
    // The effect runs one time for a load: 'link' reads no state that changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (!data) return null;
  const { races, current, suggestion } = data;
  // An ultra plan has the Packing tab, which sends the runner here for the race: its card shows from the first visit.
  const quiet = !current && mode === 'view' && !pending && (hidden || (!suggestion && !ultra && visits < COURSE_VISITS));
  if (quiet && !ultra) return null;
  if (quiet) {
    // "Not now" keeps the question away, and one line stays as the way back.
    return (
      <section style={{ ...card, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={muted}>No race picked for this plan.</span>
        <button
          type="button"
          className="os-btn"
          onClick={() => {
            moved.current = true;
            go('pick');
          }}
          style={buttonSecondary}
        >
          Pick your race
        </button>
      </section>
    );
  }
  moved.current = true;

  async function choose(raceRef: string) {
    if (working || !raceRef) return;
    setError('');
    setWorking(true);
    if (await link({ raceRef })) go('view');
    else setError('The race was not saved. Try again.');
    setWorking(false);
  }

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
      const made = (await res.json().catch(() => ({}))) as { url?: string; error?: string; warnings?: string[] };
      const id = /^\/race\/(u-[a-f0-9]{10})$/.exec(made.url ?? '')?.[1];
      // A 503 names a setting of the site: that text is for the owner of the site, not for an athlete.
      if (res.status === 503) setError('The course maker is not available now. Try again later.');
      else if (!res.ok || !id) setError(made.error || 'The race was not made. Try again.');
      else {
        writeLocal(urlKey, made.url as string);
        setWarnings(Array.isArray(made.warnings) ? made.warnings.slice(0, 6) : []);
        if (await link({ courseId: id })) go('view');
        else {
          // The course exists: a second try needs no new upload.
          setPending(id);
          go('view');
        }
      }
    } catch {
      setError('The race was not made. Check your connection and try again.');
    }
    setWorking(false);
  }

  const alert = error && (
    <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
      {error}
    </p>
  );

  if (pending && mode === 'view') {
    return (
      <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 ref={title} tabIndex={-1} style={cardTitle}>ADD YOUR COURSE TO THE RACE LIST?</h2>
        <p style={muted}>You made a 3D course for {plan.raceName}. With it in the race list, your packing list gets its aid stations, and every runner can pick the race.</p>
        {alert}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="os-btn"
            disabled={working}
            onClick={async () => {
              setError('');
              setWorking(true);
              if (await link({ courseId: pending })) setPending('');
              else setError('The race was not saved. Try again.');
              setWorking(false);
            }}
            style={{ ...buttonPrimary, opacity: working ? 0.6 : 1 }}
          >
            {working ? 'Saving…' : 'Add it'}
          </button>
          <button
            type="button"
            className="os-btn"
            disabled={working}
            onClick={() => {
              writeLocal(urlKey, '');
              setPending('');
            }}
            style={buttonSecondary}
          >
            No
          </button>
        </div>
      </section>
    );
  }

  if (current && mode === 'view') {
    return (
      <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 ref={title} tabIndex={-1} style={cardTitle}>YOUR RACE</h2>
        <p style={{ margin: 0, fontSize: 19, lineHeight: 1.3, fontWeight: 700, overflowWrap: 'anywhere' }}>{current.name}</p>
        {current.detail && <p style={muted}>{current.detail}</p>}
        <p style={muted}>The 3D course and your packing list use the same aid stations.</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <a href={`/race/${current.ref}`} className="os-btn" style={linkButton}>
            Open the 3D course
          </a>
          <button type="button" className="os-btn" onClick={() => go('pick')} style={buttonSecondary}>
            Change race
          </button>
        </div>
        {current.kind === 'added' && (
          <p style={{ ...muted, fontSize: 13 }}>
            {current.mine ? 'You added this race. Every runner can pick it now.' : 'Added by a runner.'} The app read its aid stations from race pages with AI, so check
            them against the race guide.
          </p>
        )}
        {warnings.length > 0 && (
          <div style={{ fontSize: 13, color: T.muted }}>
            <strong style={{ color: T.text }}>Check these on the course page:</strong>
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

  if (mode === 'add') {
    return (
      <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 ref={title} tabIndex={-1} style={cardTitle}>ADD YOUR RACE</h2>
        <p style={muted}>Give us the course of {plan.raceName}. We draw it in 3D and add it to the race list, where every runner can pick it.</p>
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
            <textarea id="os-course-urls" name="urls" rows={2} defaultValue={plan.raceUrl ?? ''} placeholder="https://… one link on each line" style={{ ...field, resize: 'vertical' }} />
            <span style={{ fontSize: 13, color: T.muted }}>The aid station page and the runner guide. We read the stations, cutoffs and drop bags from them. Give a link here, or type the stations below.</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="os-course-notes" style={label}>OR TYPE THE AID STATIONS</label>
            <textarea id="os-course-notes" name="notes" rows={3} maxLength={8000} placeholder="Station names with their mile marks, start time, cutoff" style={{ ...field, resize: 'vertical' }} />
          </div>
          {alert}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="submit" className="os-btn" disabled={working} style={{ ...buttonPrimary, opacity: working ? 0.6 : 1 }}>
              {working ? 'Drawing your course…' : 'Add my race'}
            </button>
            <button type="button" className="os-btn" disabled={working} onClick={() => go(current ? 'view' : 'pick')} style={buttonSecondary}>
              Cancel
            </button>
          </div>
          {working && (
            <p role="status" style={muted}>
              This takes up to a minute. Keep this page open.
            </p>
          )}
        </form>
      </section>
    );
  }

  // No race on the plan yet, or the athlete wants another one.
  const asking = mode === 'view' && suggestion;
  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2 ref={title} tabIndex={-1} style={cardTitle}>{asking ? 'IS THIS YOUR RACE?' : 'PICK YOUR RACE'}</h2>
      {asking && suggestion ? (
        <div key="ask" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <p style={{ margin: 0, fontSize: 19, lineHeight: 1.3, fontWeight: 700, overflowWrap: 'anywhere' }}>{suggestion.name}</p>
            {suggestion.detail && <p style={muted}>{suggestion.detail}</p>}
            {suggestion.kind === 'added' && <p style={{ ...muted, fontSize: 13 }}>Added by a runner.</p>}
          </div>
          <p style={muted}>This course is in 3D here, with its climbs and aid stations. Your packing list gets its aid stations too.</p>
          {alert}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="os-btn" disabled={working} onClick={() => void choose(suggestion.ref)} style={{ ...buttonPrimary, opacity: working ? 0.6 : 1 }}>
              {working ? 'Saving…' : 'Yes, that is my race'}
            </button>
            <button type="button" className="os-btn" disabled={working} onClick={() => go('pick')} style={buttonSecondary}>
              No, another race
            </button>
          </div>
        </div>
      ) : (
        <div key="pick" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p style={muted}>Pick {plan.raceName} from the races we have. You then see it in 3D, and your packing list gets its aid stations.</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="os-race-pick" style={label}>RACE</label>
            <select id="os-race-pick" value={picked} onChange={(e) => setPicked(e.target.value)} style={field}>
              <option value="">Select a race</option>
              {races.map((r) => (
                <option key={r.ref} value={r.ref}>
                  {r.name}
                  {r.detail ? ` (${r.detail})` : ''}
                  {r.kind === 'added' ? ', added by a runner' : ''}
                </option>
              ))}
            </select>
          </div>
          {alert}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="os-btn" disabled={working || !picked} onClick={() => void choose(picked)} style={{ ...buttonPrimary, opacity: working || !picked ? 0.6 : 1 }}>
              {working ? 'Saving…' : 'Use this race'}
            </button>
            <button type="button" className="os-btn" disabled={working} onClick={() => go('add')} style={buttonSecondary}>
              My race is not here
            </button>
            {current ? (
              <button type="button" className="os-btn" disabled={working} onClick={() => go('view')} style={buttonSecondary}>
                Cancel
              </button>
            ) : (
              <button
                type="button"
                className="os-btn"
                disabled={working}
                onClick={() => {
                  writeLocal(hideKey, String(visits));
                  setHidden(true);
                  go('view');
                }}
                style={buttonSecondary}
              >
                Not now
              </button>
            )}
          </div>
        </div>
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

/** Share the week: the phone's share sheet when it has one, else a copy to the clipboard. The link opens the weekly recap page with the Strava connection of this sign-in: it makes a picture of the week to save and post. */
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
        {/* me=1: the recap page reads the Strava connection of this sign-in, so the card is the athlete's own week. */}
        <a href="/app/weekly?me=1" style={{ display: 'inline-flex', alignItems: 'center', minHeight: T.tap, color: T.orangeText, fontSize: 15, fontWeight: 600, textUnderlineOffset: 3 }}>
          Open my weekly recap card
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
