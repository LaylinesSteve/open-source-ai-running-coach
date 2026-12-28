'use client';

import Link from 'next/link';
import ThemeToggle, { syncThemeColor } from '@/app/components/ThemeToggle';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { BUILD_CSS } from './BuildChart';
import Connections, { gymErrorText, timeAgo } from './Connections';
import DriftCard, { CSS as DRIFT_CSS } from './DriftCard';
import FitnessCard from './FitnessCard';
import FitnessPathCard, { CSS as PATH_CSS } from './FitnessPathCard';
import GhostCard, { CSS as GHOST_CSS } from './GhostCard';
import HrvCard from './HrvCard';
import FormPanel from './FormPanel';
import LadderChart, { LADDER_CSS } from './LadderChart';
import LoadChart from './LoadChart';
import LogList from './LogList';
import NotesCard from './NotesCard';
import OsChat from './OsChat';
import PhoneMenu, { PHONE_MENU_CSS } from './PhoneMenu';
import ReadinessCard from './ReadinessCard';
import RestingHrCard from './RestingHrCard';
import RunDetailCard, { CSS as RUN_DETAIL_CSS } from './RunDetailCard';
import RunWave, { CSS as WAVE_CSS } from './RunWave';
import SeasonTimeline, { CSS as SEASON_CSS } from './SeasonTimeline';
import SportSplitCard from './SportSplitCard';
import Tabs, { TABS_CSS, panelDomId, tabDomId, tabsFor, useHashView, type OsView, type TabId, type TabLinks } from './Tabs';
import TodayCard from './TodayCard';
import { useTrends } from './useTrends';
import YearGrid, { CSS as GRID_CSS } from './YearGrid';
import { isUltraDistance } from '@/lib/ultra-training-prompt';
import { RaceCourseCard, ShareWeekCard } from './Extras';
import PlanEdit from './PlanEdit';
import { BUILD_PLAN_ID, BuildPlanCard, TunePlanCard } from './PlanSetup';
import WeekStrip, { WeekPlan } from './WeekStrip';
import { gymPicks, lowDayReason } from '@/lib/gym-picks';
import { postJson, runGymImport } from './gym-import';
import { T, buttonPrimary, card } from './theme';

/** A line of the sync report. A warning is a sync that worked but stopped early. */
interface SyncNote {
  text: string;
  warn?: boolean;
  /** A change that the sync made, not a problem. */
  good?: boolean;
}

/** The answer of the plan's own sync route. Only the parts that this page shows. */
interface PlanSyncResponse {
  error?: string;
  rebalance?: { status: 'updated'; weekNum: number; note: string } | { status: 'skipped'; reason: string } | { status: 'failed'; error: string };
}

/** A tab with a panel. The Strength tab is a link (see strengthHref). */
type PanelId = Exclude<TabId, 'strength' | 'packing'>;

/** A small text control: the Home link, Connections and Back. */
const textControl = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: T.tap,
  padding: '0 2px',
  border: 0,
  background: 'transparent',
  color: T.muted,
  fontSize: 14,
  fontWeight: 600,
  textDecoration: 'underline',
  textUnderlineOffset: 3,
  cursor: 'pointer',
} as const;

/** All CSS rules of the Fitness OS page. The components use inline styles for the rest. */
const SHELL_CSS = `
  .os-shell { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; background: ${T.bg}; color: ${T.text}; font-family: ${T.body}; font-size: 15px; line-height: 1.5; -webkit-text-size-adjust: 100%; }
  .os-shell *, .os-shell *::before, .os-shell *::after { box-sizing: border-box; }
  .os-shell button, .os-shell input, .os-shell textarea, .os-shell select { font-family: inherit; }
  .os-shell :focus-visible { outline: 2px solid ${T.text}; outline-offset: 2px; }
  .os-shell button:disabled { cursor: default; }
  .os-shell summary { cursor: pointer; }
  .os-head, .os-main { width: 100%; max-width: ${T.column}px; margin: 0 auto; }
  .os-head { order: 0; padding: 14px 20px 0; }
  @media (min-width: 721px) {
    .os-head { padding-top: 8px; }
  }
  .os-main { order: 2; flex: 1 0 auto; padding: 18px 20px 32px; overflow-x: clip; }
  .os-panel { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
  .os-panel[hidden] { display: none; }
  .os-btn:hover:not(:disabled) { filter: brightness(0.94); }
  .os-text-btn:hover { color: ${T.text}; }
  .os-col { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
  .os-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  ${TABS_CSS}
  ${PHONE_MENU_CSS}
  ${BUILD_CSS}
  ${LADDER_CSS}
  ${PATH_CSS}
  ${SEASON_CSS}
  ${DRIFT_CSS}
  ${RUN_DETAIL_CSS}
  ${GHOST_CSS}
  ${GRID_CSS}
  ${WAVE_CSS}
  /* Desktop: a wide page. Two columns for Today, Plan and Trends; one reading column for the rest. */
  @media (min-width: 1024px) {
    .os-head, .os-main, .os-tabs { max-width: ${T.wide}px; padding-left: 32px; padding-right: 32px; }
    .os-head { padding-top: 16px; }
    .os-main { padding-top: 28px; padding-bottom: 56px; }
    .os-notes { max-width: ${T.reading}px; }
    .os-panel--split, .os-panel--even { display: grid; gap: 24px; align-items: start; }
    .os-panel--split { grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); }
    .os-panel--even { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .os-panel--narrow { max-width: ${T.reading}px; }
    .os-col { gap: 24px; }
    .os-side { position: sticky; top: 24px; }
    .os-side-card { border: 1px solid ${T.line}; border-radius: ${T.radius}px; padding: 18px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .os-shell *, .os-shell *::before, .os-shell *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
  }
`;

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
  const [syncErrors, setSyncErrors] = useState<SyncNote[]>([]);
  const [planSyncing, setPlanSyncing] = useState(false);
  // One plan change at a time: the coach form and the miles form of a day lock each other and the sync.
  const [planEditing, setPlanEditing] = useState(false);
  /** A request from "Tune your plan" for the coach form. */
  const [planSeed, setPlanSeed] = useState<{ text: string; n: number } | undefined>(undefined);
  const [daySaving, setDaySaving] = useState(false);
  const planId = initial.plan?.id;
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
  // The gym days that fit the run plan. Made here too, so a click on "I'm going" changes the picks at once.
  // The level is the server's level, not the level of the selector: the page and the coach notes then give the same days.
  const picks = useMemo(
    () =>
      gymPicks(
        [
          { days: initial.week, phase: initial.plan?.weekPhase, raceWeek: initial.plan?.weekRace },
          ...(initial.planWeeks ?? []).map((w) => ({ days: w.days, phase: w.phase, raceWeek: w.raceWeek })),
        ],
        {
          today: initial.today,
          intents,
          level: initial.gymLevel,
          raceDate: initial.plan?.raceDate,
          before: initial.pastWeeks?.at(-1)?.days,
          lowToday: lowDayReason(initial.recovery, initial.training),
          gymDays: initial.gymDays,
        },
      ),
    [initial.week, initial.planWeeks, initial.pastWeeks, initial.plan, initial.today, initial.gymLevel, initial.recovery, initial.training, initial.gymDays, intents],
  );
  const [intentBusy, setIntentBusy] = useState(false);
  const [intentError, setIntentError] = useState('');
  const intentSaving = useRef(false);
  const started = useRef(false);
  const alive = useRef(true);
  // The view (a tab, or Connections) comes from the URL hash. It is "today" on the first render.
  const [hashView, setView] = useHashView(initial);
  // The Packing tab is for a plan of an ultra. A link to it with another plan opens Today.
  const ultra = !!initial.plan?.distance && isUltraDistance(initial.plan.distance);
  // The Visualize tab is for an athlete with a plan: the race of the plan has the course.
  // The Strength tab has no panel: it is a link to the strength page of the athlete. Their own workouts come first,
  // then the tracker of the plan, then the page that starts a workout.
  const strengthHref = initial.strengthId && /^[a-f0-9]{12}$/.test(initial.strengthId) ? `/app/strength/${initial.strengthId}` : initial.plan ? `/app/plan/${encodeURIComponent(initial.plan.id)}/strength` : '/app/strength/new';
  // The Packing tab has no panel either: it is a link to the packing tool, which starts with the race of the plan.
  const packingHref = ultra && initial.plan ? `/app/packing?plan=${encodeURIComponent(initial.plan.id)}` : '';
  // The Visualize tab is a link to the 3D course when the plan has its race. The panel stays for the two cases with
  // work to do in it: a plan with no race yet (the athlete picks or adds it there, and reads the notes on a new course),
  // and "Change race" on the course page (the address has ?race=pick).
  const courseHref = initial.plan?.courseUrl && /^\/race\/[A-Za-z0-9_-]+$/.test(initial.plan.courseUrl) ? initial.plan.courseUrl : '';
  const [raceSetup] = useState(!courseHref);
  // false until the address is read, after the first draw: the server does not have it.
  const [addressRead, setAddressRead] = useState(false);
  const [pickRace, setPickRace] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('race') === 'pick') {
      setPickRace(true);
      // The request is for this visit only: without it in the address, a reload or a later visit gets the link to the course again.
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash);
    }
    setAddressRead(true);
  }, []);
  const visualizeHref = courseHref && !raceSetup && !pickRace ? courseHref : '';
  const tabLinks: TabLinks = { strength: strengthHref, ...(packingHref ? { packing: packingHref } : {}), ...(visualizeHref ? { visualize: visualizeHref } : {}) };
  const view =
    (hashView === 'packing' && !ultra) || (hashView === 'visualize' && !initial.plan) || hashView in tabLinks ? 'today' : hashView;
  // A saved mode can differ from the mode of the device: the browser bar then takes the ground of the saved mode.
  useEffect(() => syncThemeColor(), []);
  // An address with #strength, #packing or #visualize goes to the tool page of that tab. It takes the place of this
  // history entry, so Back does not loop. It waits for the read of the address: ?race=pick keeps the Visualize panel.
  const linkedHref = hashView === 'strength' ? strengthHref : hashView === 'packing' ? packingHref : hashView === 'visualize' ? visualizeHref : '';
  useEffect(() => {
    if (addressRead && linkedHref) window.location.replace(linkedHref);
  }, [addressRead, linkedHref]);
  // The tab to go back to from Connections.
  const lastTab = useRef<TabId>('today');
  const backButton = useRef<HTMLButtonElement>(null);
  const connectionsButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  // Where the keyboard focus goes after Connections opens or closes from its own controls.
  const focusNext = useRef<'back' | 'connections' | null>(null);
  // The signature that the coach notes were last requested for: one request for each signature.
  const asked = useRef('');
  // The notes signature of the newest snapshot. An answer for an older signature is not shown.
  const liveSignature = useRef(initial.notes.signature);
  liveSignature.current = initial.notes.signature;

  const lastSyncAt = newest(status.strava.lastSyncAt, status.gym.lastSyncAt);
  // The year, the watch days and the single runs load when Trends first shows, and again after a sync.
  // They wait for a sync that runs, so they do not read the log from before it.
  const more = useTrends(view === 'trends' && !syncing, initial.today, `${lastSyncAt ?? ''}|${initial.recovery.lastSyncAt ?? ''}|${initial.today}`);
  // With no year and no watch days, the cards that need them stay away: the note above the cards says why.
  const moreFailed = more.failed && !more.trends;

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
        setSyncErrors([{ text: data?.error || 'Sync did not finish. Try again.' }]);
      } else {
        const errors: SyncNote[] = [];
        // A source that is not set up is not an error; Connections says how to set it up.
        if (!data.strava.ok && data.strava.code !== 'no_strava') errors.push({ text: `Strava: ${data.strava.error}` });
        // The same for a gym with only the email sign-in values: Connections explains the captcha.
        if (!data.gym.ok && data.gym.code !== 'not_configured' && data.gym.code !== 'signin_unsupported') {
          errors.push({ text: `Gym: ${data.gym.code === 'locked' ? 'Another gym sync is still running. Try again in a minute.' : gymErrorText(data.gym.code, data.gym.error)}` });
        }
        // The gym sync stopped early (StreamFit was busy or slow). The data so far is saved.
        if (data.gym.ok && data.gym.warning) errors.push({ text: `Gym: ${data.gym.warning}`, warn: true });
        // The same call reads the watch's recovery data when Garmin is set up.
        if (recoveryConfigured && data.recovery && !data.recovery.ok && data.recovery.error) errors.push({ text: `Garmin: ${data.recovery.error}` });
        setSyncErrors(errors);
      }
      router.refresh();
    } catch {
      if (alive.current) setSyncErrors([{ text: 'Sync did not finish. Check your connection and try again.' }]);
    }
    if (alive.current) setSyncing(false);
    // Then the linked plan's own sync: it logs the runs on the plan and adjusts the rest of this week to the weekly
    // mileage goal. It runs after the sources, so the coach has the new data, and the page is usable while it runs.
    if (!planId || !alive.current) return;
    setPlanSyncing(true);
    try {
      const { ok, status: httpStatus, data } = await postJson<PlanSyncResponse>(`/api/plan/${planId}/sync`, { today });
      if (!alive.current) return;
      const add = (note: SyncNote) => setSyncErrors((notes) => [...notes, note]);
      // 400: the plan has no Strava link or no week data yet. That is a setup state, not a failed sync.
      if (!ok) {
        if (httpStatus !== 400) add({ text: `Plan: ${data?.error || 'The plan did not update.'}`, warn: true });
      }
      else if (data?.rebalance?.status === 'updated') add({ text: `Week ${data.rebalance.weekNum} adjusted. ${data.rebalance.note}`.trim(), good: true });
      else if (data?.rebalance?.status === 'failed') add({ text: `Plan: this week was not adjusted. ${data.rebalance.error}`, warn: true });
      router.refresh();
    } catch {
      if (alive.current) setSyncErrors((notes) => [...notes, { text: 'Plan: the plan did not update. Try again.', warn: true }]);
    }
    if (alive.current) setPlanSyncing(false);
  }, [router, recoveryConfigured, today, planId]);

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

  useEffect(() => {
    if (view !== 'connections') lastTab.current = view;
    const target = focusNext.current;
    focusNext.current = null;
    if (target === 'back' && view === 'connections') backButton.current?.focus();
    if (target === 'connections' && view !== 'connections') {
      // On a phone the header button is hidden: Connections is in the menu.
      const header = connectionsButton.current;
      (header?.offsetParent ? header : menuButton.current)?.focus();
    }
  }, [view]);

  function openConnections() {
    focusNext.current = 'back';
    setView('connections');
  }

  /** Goes to the "Build my plan" card on the Plan tab. The card is hidden until the tab shows, so the scroll waits for it. */
  function openBuildPlan() {
    setView('plan');
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const target = document.getElementById(BUILD_PLAN_ID);
        target?.scrollIntoView({ block: 'start' });
        target?.focus({ preventScroll: true });
      })
    );
  }
  const onBuildPlan = !initial.plan && initial.planOffer ? openBuildPlan : undefined;

  function closeConnections() {
    focusNext.current = 'connections';
    setView(lastTab.current);
  }

  /** The props of a tab's panel. Every panel stays mounted: a hidden one keeps its state and its requests. */
  const PANEL_LAYOUT: Record<PanelId, string> = { today: 'split', plan: 'split', trends: 'even', log: 'narrow', form: 'narrow', coach: 'narrow', visualize: 'narrow' };
  const panel = (id: PanelId) => ({
    role: 'tabpanel',
    id: panelDomId(id),
    'aria-labelledby': tabDomId(id),
    className: `os-panel os-panel--${PANEL_LAYOUT[id]}`,
    hidden: view !== id,
  });
  const hiddenTabs: TabId[] = [...(initial.plan ? [] : (['visualize'] as TabId[])), ...(ultra ? [] : (['packing'] as TabId[]))];
  const section = tabsFor().find((t) => t.id === view);
  const sectionName = section ? (section.name ?? section.label) : 'Connections';
  const busy = syncing || importing || planSyncing || planEditing || daySaving;
  const week = initial.load[initial.load.length - 1];

  return (
    <div className="os-shell">
      <style>{SHELL_CSS}</style>

      <PhoneMenu view={view} onSelect={setView} onConnections={openConnections} hide={hiddenTabs} links={tabLinks} buttonRef={menuButton} />

      <div className="os-head">
        <div className="os-wide-only" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Link href="/" className="os-text-btn" style={textControl}>
            <span aria-hidden="true">←&nbsp;</span>Home
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <ThemeToggle />
            <button
              ref={connectionsButton}
              type="button"
              className="os-text-btn"
              aria-controls={panelDomId('connections')}
              aria-expanded={view === 'connections'}
              onClick={openConnections}
              style={textControl}
            >
              Connections
            </button>
          </div>
        </div>

        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0 10px', fontFamily: T.display, fontSize: 48, lineHeight: 1, letterSpacing: '0.02em', fontWeight: 400 }}>
              {/* On a phone no tab row shows the section, so the title names it. */}
              <span className="os-wide-only">TODAY</span>
              <span className="os-phone-only">{sectionName.toUpperCase()}</span>
              <span style={{ fontSize: 22, letterSpacing: '0.04em', color: T.faint, fontVariantNumeric: T.nums, whiteSpace: 'nowrap' }}>{dateLabel(initial.today)}</span>
            </h1>
            <p role={syncing ? 'status' : undefined} style={{ margin: '4px 0 0', color: T.muted, fontSize: 13, fontVariantNumeric: T.nums }}>
              {syncing ? 'Working…' : planSyncing ? 'Updating your plan…' : synced}
            </p>
          </div>
          <button
            type="button"
            className="os-btn"
            disabled={busy}
            onClick={() => void sync()}
            style={{ ...buttonPrimary, flex: 'none', cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1 }}
          >
            {syncing ? 'Working…' : 'Sync'}
          </button>
        </header>

        {syncErrors.length > 0 && (
          <div className="os-notes" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
            {syncErrors.map((note) => (
              <p
                key={note.text}
                role={note.warn || note.good ? 'status' : 'alert'}
                style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: note.good ? T.greenTint : note.warn ? T.orangeTint : T.redTint, color: T.text, fontSize: 14, overflowWrap: 'anywhere' }}
              >
                <strong>{note.good ? 'Plan updated. ' : note.warn ? 'Note. ' : 'Error. '}</strong>
                {note.text}
              </p>
            ))}
          </div>
        )}
      </div>

      <Tabs view={view} onSelect={setView} hide={hiddenTabs} links={tabLinks} />

      <div className="os-main">
        <div {...panel('today')}>
          <div className="os-col">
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
            pick={picks[initial.today]}
            onIntent={(next) => void chooseIntent(next)}
            intentBusy={intentBusy}
            intentError={intentError}
            onOpenConnections={openConnections}
            onBuildPlan={onBuildPlan}
          />
          </div>
          <div className="os-col os-side os-side-card">
            <WeekStrip week={initial.week} load={week} today={initial.today} plan={initial.plan} intents={intents} goalMiles={initial.weekGoalMiles} ownGymDays={!!initial.gymDays?.length} />
          </div>
          {/* Its own grid item, so the card is not a box inside the box of the week strip. */}
          <div className="os-col os-share">
            <ShareWeekCard load={week} goalText={initial.plan?.weekMiles ?? (initial.weekGoalMiles ? `${initial.weekGoalMiles} mi` : undefined)} raceName={initial.plan?.raceName} />
          </div>
        </div>

        <div {...panel('plan')}>
          <WeekPlan ownGymDays={!!initial.gymDays?.length} onBuildPlan={onBuildPlan} goalMiles={initial.account === 'user' ? (initial.weekGoalMiles ?? 0) : undefined} week={initial.week} past={initial.pastWeeks} later={initial.planWeeks} picks={picks} busy={syncing || planSyncing || planEditing} onSaving={setDaySaving} today={initial.today} plan={initial.plan} intents={intents} />
          {initial.plan ? (
            <div className="os-col os-side">
              <PlanEdit planId={initial.plan.id} today={today} busy={syncing || planSyncing || daySaving} onWorking={setPlanEditing} seed={planSeed} />
              {initial.planProfile && (
                <TunePlanCard
                  profile={initial.planProfile}
                  busy={syncing || planSyncing || daySaving || planEditing}
                  onAsk={(text) => setPlanSeed((old) => ({ text, n: (old?.n ?? 0) + 1 }))}
                />
              )}
            </div>
          ) : (
            initial.planOffer && (
              <div className="os-col os-side">
                <BuildPlanCard offer={initial.planOffer} today={today} busy={syncing} />
              </div>
            )
          )}
        </div>

        <div {...panel('trends')}>
          {moreFailed && (
            <p role="status" className="os-span" style={{ margin: 0, color: T.muted, fontSize: 14 }}>
              Some cards could not load their data. Reload the page to try again.
            </p>
          )}
          <LoadChart load={initial.load} />
          <FitnessCard training={initial.training ?? null} account={initial.account} />
          <FitnessPathCard
            training={initial.training}
            plan={initial.plan}
            week={initial.week}
            planWeeks={initial.planWeeks}
            load={initial.load}
            today={initial.today}
          />
          {!moreFailed && <ReadinessCard recovery={more.trends?.recovery} training={initial.training} today={initial.today} />}
          <LadderChart ladder={initial.ladder} today={initial.today} raceName={initial.plan?.raceName} />
          <SeasonTimeline
            plan={initial.plan}
            week={initial.week}
            pastWeeks={initial.pastWeeks}
            planWeeks={initial.planWeeks}
            today={initial.today}
          />
          <DriftCard details={more.details} loading={more.detailsLoading} today={initial.today} />
          <RunDetailCard details={more.details} loading={more.detailsLoading} today={initial.today} />
          {!moreFailed && (
            <>
              <GhostCard year={more.trends?.year} today={initial.today} />
              <SportSplitCard year={more.trends?.year} today={initial.today} />
              <YearGrid year={more.trends?.year} today={initial.today} />
              <RunWave year={more.trends?.year} today={initial.today} />
              <HrvCard recovery={more.trends?.recovery} today={initial.today} />
              <RestingHrCard recovery={more.trends?.recovery} today={initial.today} />
            </>
          )}
        </div>

        <div {...panel('log')}>
          <LogList initial={initial.entries} today={initial.today} level={level} />
        </div>

        <div {...panel('form')}>
          <FormPanel form={initial.form} today={initial.today} />
        </div>

        {initial.plan && (
          <div {...panel('visualize')}>
            <RaceCourseCard plan={initial.plan} active={view === 'visualize'} pick={pickRace} />
          </div>
        )}

        <div {...panel('coach')}>
          {status.aiEnabled ? (
            <OsChat initial={initial.chat} today={initial.today} active={view === 'coach'} />
          ) : (
            <p style={{ ...card, margin: 0, color: T.muted }}>
              {initial.account === 'user' ? (
                'The coach is not available yet.'
              ) : (
                <>
                  The coach is off. Set <code>GEMINI_API_KEY</code>, then redeploy.
                </>
              )}
            </p>
          )}
        </div>

        <section id={panelDomId('connections')} aria-label="Connections" className="os-panel os-panel--narrow" hidden={view !== 'connections'}>
          <button ref={backButton} type="button" className="os-text-btn" onClick={closeConnections} style={{ ...textControl, alignSelf: 'flex-start' }}>
            <span aria-hidden="true">←&nbsp;</span>Back
          </button>
          <Connections account={initial.account} today={initial.today} status={status} plan={initial.plan} recovery={initial.recovery} onImport={() => void importHistory()} importing={importing} importProgress={importProgress} />
        </section>
      </div>
    </div>
  );
}
