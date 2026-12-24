'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  GYM_LEVELS,
  GYM_TOKEN_CHANNEL,
  OS_LEVEL_STORAGE_KEY,
  OS_VIEW,
  type GymIntent,
  type GymIntents,
  type GymLevel,
  type OsBriefResponse,
  type OsGymIntentResponse,
  type OsSnapshot,
  type OsSyncResponse,
  type TodayNotes,
} from '@/lib/os-types';
import Connections, { gymErrorText, timeAgo } from './Connections';
import FitnessCard from './FitnessCard';
import LoadChart from './LoadChart';
import LogList from './LogList';
import NotesCard from './NotesCard';
import OsChat from './OsChat';
import TodayCard from './TodayCard';
import WeekStrip from './WeekStrip';
import { postJson, runGymImport } from './gym-import';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';

/** "Thu, Dec 24". Built in UTC so the server and the browser give the same text. */
function dateLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function newest(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

export default function OsClient({ initial }: { initial: OsSnapshot }) {
  const router = useRouter();
  const { status } = initial;
  const recoveryConfigured = initial.recovery.configured;
  // Each request sends the day that the page shows, so the notes and the sync are for that same day.
  const today = initial.today;

  const [now, setNow] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncErrors, setSyncErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [notes, setNotes] = useState<TodayNotes>(initial.notes);
  const [notesBusy, setNotesBusy] = useState(false);
  const [notesError, setNotesError] = useState('');
  // false until the first sync of the visit is done, so the coach notes are written from the new data.
  const [ready, setReady] = useState(false);
  const [level, setLevel] = useState<GymLevel>(initial.gymLevel);
  // The owner's choices for the class days. A click shows at once, before the save.
  const [intents, setIntents] = useState<GymIntents>(initial.gymIntent ?? {});
  const [intentBusy, setIntentBusy] = useState(false);
  const [intentError, setIntentError] = useState('');
  const intentSaving = useRef(false);
  const started = useRef(false);
  const alive = useRef(true);
  // The signature that the coach notes were last requested for: one request for each signature.
  const asked = useRef('');
  // The notes signature of the newest snapshot. An answer for an older signature is not shown.
  const liveSignature = useRef(initial.notes.signature);
  liveSignature.current = initial.notes.signature;

  const lastSyncAt = newest(status.strava.lastSyncAt, status.gym.lastSyncAt);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // The clock is read after mount so the server and the browser render the same text.
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [lastSyncAt]);

  // The connect page, in another tab, tells this page that the stored gym token changed. The message has no token.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(GYM_TOKEN_CHANNEL);
    channel.onmessage = () => router.refresh();
    return () => channel.close();
  }, [router]);

  // The Back button can show this page again from the browser's page cache, with the old status. Then the data is read again.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) router.refresh();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [router]);

  // localStorage is not there on the server, so the saved level is read after mount.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(OS_LEVEL_STORAGE_KEY);
      if (saved && (GYM_LEVELS as readonly string[]).includes(saved)) setLevel(saved as GymLevel);
    } catch {
      // Private mode can block storage. The env level stays.
    }
  }, []);

  function chooseLevel(next: GymLevel) {
    setLevel(next);
    try {
      window.localStorage.setItem(OS_LEVEL_STORAGE_KEY, next);
    } catch {
      // The level still applies to this visit.
    }
  }

  const sync = useCallback(async () => {
    setSyncing(true);
    setSyncErrors([]);
    try {
      const { ok, data } = await postJson<OsSyncResponse>('/api/os/sync', { today });
      if (!alive.current) return;
      if (!ok || !data || !data.strava || !data.gym) {
        setSyncErrors([data?.error || 'Sync did not finish. Try again.']);
      } else {
        const errors: string[] = [];
        // A source that is not set up is not an error; Connections says how to set it up.
        if (!data.strava.ok && data.strava.code !== 'no_strava') errors.push(`Strava: ${data.strava.error}`);
        // The same for a gym with only the email sign-in values: Connections explains the captcha.
        if (!data.gym.ok && data.gym.code !== 'not_configured' && data.gym.code !== 'signin_unsupported') {
          errors.push(`Gym: ${data.gym.code === 'locked' ? 'Another gym sync is still running. Try again in a minute.' : gymErrorText(data.gym.code, data.gym.error)}`);
        }
        // The gym sync stopped early (StreamFit was busy or slow). The data so far is saved.
        if (data.gym.ok && data.gym.warning) errors.push(`Gym: ${data.gym.warning}`);
        // The same call reads the watch's recovery data when Garmin is set up.
        if (recoveryConfigured && data.recovery && !data.recovery.ok && data.recovery.error) errors.push(`Garmin: ${data.recovery.error}`);
        setSyncErrors(errors);
      }
      router.refresh();
    } catch {
      if (alive.current) setSyncErrors(['Sync did not finish. Check your connection and try again.']);
    }
    if (alive.current) setSyncing(false);
  }, [router, recoveryConfigured, today]);

  const loadNotes = useCallback(async (force: boolean) => {
    setNotesBusy(true);
    setNotesError('');
    try {
      const { ok, data } = await postJson<OsBriefResponse>('/api/os/brief', force ? { today, force: true } : { today });
      if (!alive.current) return;
      if (ok && data?.notes) {
        // The day changed while the request ran (a sync, or a click on a class button): the answer is not for the
        // day that the page shows. asked stays as it is, and the page reads the day again: the effect below then
        // asks for the new signature, or the new snapshot already has the stored coach notes.
        if (data.notes.signature === liveSignature.current) {
          asked.current = data.notes.signature;
          setNotes(data.notes);
        } else {
          router.refresh();
        }
      } else {
        setNotesError(data?.error || 'The notes did not refresh. Try again.');
      }
    } catch {
      if (alive.current) setNotesError('The notes did not refresh. Check your connection and try again.');
    }
    if (alive.current) setNotesBusy(false);
  }, [router, today]);

  // One time on mount: sync old data first.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const connected = Boolean(status.strava.source || status.gym.configured || recoveryConfigured);
    const age = lastSyncAt ? Date.now() - Date.parse(lastSyncAt) : Infinity;
    const needsSync = connected && !(age < OS_VIEW.autoSyncMs);
    void (async () => {
      if (needsSync) await sync();
      if (alive.current) setReady(true);
    })();
    // The ref makes this run one time, so the first snapshot is the only input.
  }, []);

  // A new snapshot (after a sync) brings the notes for the new data.
  useEffect(() => {
    setNotes(initial.notes);
  }, [initial.notes]);

  // A new snapshot brings the saved choices. While a save runs, the click on the page stays.
  useEffect(() => {
    if (!intentSaving.current) setIntents(initial.gymIntent ?? {});
  }, [initial.gymIntent]);

  // "I'm going", "Not going" or Undo for today's class: show it at once, save it, then read the day again.
  // The new snapshot has a new notes signature, so the notes refresh (the rule notes at once, then the coach notes).
  async function chooseIntent(next: GymIntent | null) {
    if (intentSaving.current) return;
    intentSaving.current = true;
    const before = intents;
    const optimistic = { ...intents };
    if (next) optimistic[today] = next;
    else delete optimistic[today];
    setIntents(optimistic);
    setIntentBusy(true);
    setIntentError('');
    let saved = false;
    try {
      const { ok, data } = await postJson<OsGymIntentResponse>('/api/os/gym/intent', { date: today, intent: next, today });
      if (!alive.current) return;
      if (ok && data?.intents && typeof data.intents === 'object') {
        setIntents(data.intents);
        saved = true;
      } else {
        setIntents(before);
        setIntentError(data?.error || 'Your choice was not saved. Try again.');
      }
    } catch {
      if (alive.current) {
        setIntents(before);
        setIntentError('Your choice was not saved. Check your connection and try again.');
      }
    } finally {
      intentSaving.current = false;
    }
    if (!alive.current) return;
    setIntentBusy(false);
    if (saved) router.refresh();
  }

  // The snapshot shows the rule notes at once. The coach notes are requested one time for each signature.
  // No request starts while one is in flight: the snapshot after a sync arrives with a new signature while the
  // first request still runs, and that request already answers for the new data. The check runs again when it returns.
  useEffect(() => {
    if (!ready || syncing || notesBusy || !status.aiEnabled) return;
    const current = initial.notes;
    if (current.source !== 'rules' || asked.current === current.signature) return;
    asked.current = current.signature;
    void loadNotes(false);
  }, [ready, syncing, notesBusy, status.aiEnabled, initial.notes, loadNotes]);

  async function importHistory() {
    if (importing) return;
    setImporting(true);
    setImportProgress('Starting…');
    const result = await runGymImport(today, setImportProgress, () => alive.current);
    if (!result) return;
    setImportProgress(result.message);
    setImporting(false);
    router.refresh();
  }

  const synced = lastSyncAt ? (now !== null ? `Synced ${timeAgo(lastSyncAt, now)}` : 'Synced') : 'Not synced yet';

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', color: '#f5f5f5' }}>
      <style>{`
        .os-primary:hover:not(:disabled) { background: #f06a12; }
        .os-refresh:hover:not(:disabled) { border-color: #a3a3a3; }
        .os-home:hover { background: #333; }
      `}</style>
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '1rem 1rem 2rem', display: 'flex', flexDirection: 'column', gap: 16, lineHeight: 1.5 }}>
        <Link
          href="/"
          className="os-home"
          style={{ alignSelf: 'flex-start', padding: '10px 18px', background: '#262626', color: '#f5f5f5', borderRadius: 8, fontSize: '0.9rem', textDecoration: 'none', fontWeight: 500 }}
        >
          ← Home
        </Link>

        <header style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 40, lineHeight: 1, letterSpacing: '0.03em', fontWeight: 400 }}>
              TODAY{' '}
              <span style={{ fontSize: 22, color: '#a3a3a3', fontVariantNumeric: 'lining-nums tabular-nums', whiteSpace: 'nowrap' }}>{dateLabel(initial.today)}</span>
            </h1>
            <p role={syncing ? 'status' : undefined} style={{ margin: '6px 0 0', color: '#737373', fontSize: '0.85rem', fontVariantNumeric: 'lining-nums tabular-nums' }}>
              {syncing ? 'Working…' : synced}
            </p>
          </div>
          <button
            type="button"
            className="os-primary"
            disabled={syncing || importing}
            onClick={() => void sync()}
            style={{
              minHeight: 44,
              padding: '0 20px',
              borderRadius: 8,
              border: 'none',
              background: '#e85d04',
              color: '#fff',
              fontWeight: 600,
              fontSize: '0.95rem',
              cursor: syncing || importing ? 'default' : 'pointer',
              opacity: syncing || importing ? 0.6 : 1,
            }}
          >
            {syncing ? 'Working…' : 'Sync'}
          </button>
        </header>

        {syncErrors.map((text) => (
          <p key={text} role="alert" style={{ margin: 0, color: '#f87171', fontSize: '0.9rem' }}>
            {text}
          </p>
        ))}

        <NotesCard
          notes={notes}
          recovery={initial.recovery}
          training={initial.training ?? null}
          today={initial.today}
          busy={notesBusy}
          disabled={syncing}
          error={notesError}
          onRefresh={() => void loadNotes(true)}
        />

        <TodayCard
          snapshot={initial}
          level={level}
          onLevel={chooseLevel}
          intent={intents[today]}
          onIntent={(next) => void chooseIntent(next)}
          intentBusy={intentBusy}
          intentError={intentError}
        />
        <WeekStrip week={initial.week} load={initial.load[initial.load.length - 1]} today={initial.today} plan={initial.plan} intents={intents} />
        <LoadChart load={initial.load} />
        <FitnessCard training={initial.training ?? null} />
        <LogList initial={initial.entries} today={initial.today} level={level} />
        {status.aiEnabled && <OsChat initial={initial.chat} today={initial.today} />}
        <Connections status={status} plan={initial.plan} recovery={initial.recovery} onImport={() => void importHistory()} importing={importing} importProgress={importProgress} />
      </div>
    </div>
  );
}
