'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import HubBar from '@/app/components/HubBar';
import {
  EMPTY_SETUP,
  MAX_ITEMS,
  PACK_CATEGORIES,
  STOCK_LISTS,
  analyzeStops,
  applyOps,
  applySetupPatch,
  buildList,
  newItemId,
  raceInsights,
  setupFromRace,
  sheetRows,
  suggestedStockKey,
  type PackItem,
  type PackOp,
  type PackingPreset,
  type RaceFacts,
  type RaceSetup,
} from '@/lib/packing';
import { xlsxFile } from '@/lib/packing-xlsx';

const STORAGE_KEY = 'packing-list';
const MAX_MESSAGE_CHARS = 2000;
const ORANGE = 'var(--c-accent)';

type ChatMessage = { role: 'user' | 'assistant'; content: string; changes?: string[] };
/** planId: the plan that the list is for. courseSlug: the race of the plan that was applied. keptPlanId: the runner chose to keep a list of another race for this plan. */
type Saved = { setup: RaceSetup; items: PackItem[]; chat: ChatMessage[]; planId?: string; courseSlug?: string; keptPlanId?: string };

/** The setup with the race of the athlete's plan: the course facts when the plan has a 3D course, and the plan's name, date and length. */
function withPreset(setup: RaceSetup, preset: PackingPreset): RaceSetup {
  // The same race again: the values that the runner typed stay.
  const same = !!preset.race && preset.race.slug === setup.raceSlug;
  // With no race from the list, the numbers of another race (town, climb, gaps) do not stay under the plan's name.
  const other = !preset.race && !!setup.raceName && setup.raceName !== preset.raceName;
  const base = preset.race
    ? setupFromRace(preset.race, setup)
    : other
      ? { ...EMPTY_SETUP, preferences: setup.preferences }
      : setup;
  const date = preset.date || base.date;
  // The weather belongs to a place and a date: it stays only for the same race on the same date.
  const keepWeather = (same || (!preset.race && !other)) && date === setup.date;
  return {
    ...base,
    ...(same ? { goalHours: setup.goalHours, startTime: setup.startTime } : {}),
    // The rules of one race are not the rules of another.
    ...(preset.race && !same ? { requiredGear: '' } : {}),
    highF: keepWeather ? setup.highF : null,
    lowF: keepWeather ? setup.lowF : null,
    rainChance: keepWeather ? setup.rainChance : null,
    raceName: preset.raceName || base.raceName,
    date,
    distanceMi: preset.race ? base.distanceMi : (preset.distanceMi ?? base.distanceMi),
  };
}

const STARTERS = [
  'I’m running the Leadville 100 on August 21. My goal is 28 hours.',
  'Build my list for this race',
  'I can’t eat gels. What should I carry?',
  'My crew meets me at every crew stop',
];

const CSS = `
.pack-page { min-height: 100vh; background: var(--c-bg); color: var(--c-text); line-height: 1.5; }
.pack-wrap { max-width: 1240px; margin: 0 auto; padding: 1rem 1rem 3rem; }
/* minmax(0, 1fr): a wide child (the item table) scrolls in its own box and does not widen the page. */
.pack-grid { display: grid; gap: 24px; align-items: start; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 1080px) {
  .pack-grid { grid-template-columns: 400px minmax(0, 1fr); }
  .pack-chat { position: sticky; top: 16px; }
}
.pack-card.pack-chat { border: 2px solid ${ORANGE}; background: linear-gradient(180deg, color-mix(in srgb, var(--c-accent) 14%, transparent), var(--c-card) 140px); box-shadow: 0 0 0 4px rgba(232, 93, 4, 0.12), 0 12px 40px rgba(232, 93, 4, 0.18); }
.pack-badge { display: inline-block; margin-bottom: 8px; padding: 2px 10px; border-radius: 999px; background: var(--c-accent-strong); color: #fff; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
.pack-stock-links { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 20px; font-size: 0.9rem; color: var(--c-muted); }
.pack-card { background: var(--c-card); border: 1px solid var(--c-line); border-radius: 10px; padding: 1rem; }
.pack-h2 { margin: 0 0 12px; font-family: 'Bebas Neue', sans-serif; font-weight: 400; font-size: 1.6rem; letter-spacing: 0.03em; line-height: 1; }
.pack-fields { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); }
.pack-label { display: flex; flex-direction: column; gap: 4px; font-size: 0.8rem; color: var(--c-muted); }
.pack-input { width: 100%; box-sizing: border-box; padding: 0.5rem 0.6rem; border-radius: 8px; border: 1px solid var(--c-line-field); background: var(--c-bg); color: var(--c-text); font: inherit; font-size: 1rem; }
.pack-input::placeholder, .pack-cell::placeholder { color: var(--c-faint); opacity: 1; }
.pack-input:focus-visible, .pack-cell:focus-visible, .pack-btn:focus-visible { outline: 2px solid ${ORANGE}; outline-offset: 1px; }
.pack-btn { padding: 0.55rem 0.9rem; border-radius: 8px; border: 1px solid var(--c-line-strong); background: var(--c-line); color: var(--c-text); font: inherit; font-size: 0.9rem; font-weight: 600; cursor: pointer; }
.pack-btn:disabled { opacity: 0.6; cursor: default; }
.pack-btn-main { background: var(--c-accent-strong); border-color: var(--c-accent-strong); color: #fff; }
.pack-link { padding: 0; border: none; background: none; color: var(--c-muted); font: inherit; font-size: 0.85rem; text-decoration: underline; cursor: pointer; }
.pack-sheet { overflow-x: auto; border: 1px solid var(--c-line); border-radius: 10px; background: var(--c-card); }
.pack-sheet table { width: 100%; min-width: 780px; border-collapse: collapse; font-size: 0.92rem; }
.pack-sheet th { position: sticky; top: 0; text-align: left; padding: 8px 6px; background: var(--c-raise); color: var(--c-muted); font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; border-bottom: 1px solid var(--c-line-strong); }
.pack-sheet td { padding: 0; border-bottom: 1px solid var(--c-line); border-right: 1px solid var(--c-line); }
.pack-sheet td:last-child { border-right: none; }
.pack-cell { width: 100%; box-sizing: border-box; padding: 7px 6px; border: none; background: transparent; color: var(--c-text); font: inherit; }
.pack-cell.num { text-align: center; }
.pack-cat td { padding: 10px 8px 6px; background: var(--c-raise); font-family: 'Bebas Neue', sans-serif; font-size: 1.15rem; letter-spacing: 0.05em; color: var(--c-accent-text); }
.pack-x { width: 100%; padding: 7px 0; border: none; background: none; color: var(--c-faint); font-size: 1rem; cursor: pointer; }
.pack-x:hover { color: var(--c-bad-text); }
`;

function numberOrNull(value: string): number | null {
  return value.trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value);
}

/** `preset`: the race of the athlete's plan, when the page opens from the Athlete OS. */
export default function PackingClient({ races, preset }: { races: RaceFacts[]; preset?: PackingPreset }) {
  /** The plan that the list on this device is for. */
  const [planId, setPlanId] = useState<string | undefined>(undefined);
  /** A list of another race is on this device: the athlete chooses before the plan's race replaces it. */
  const [offerPlan, setOfferPlan] = useState(false);
  const [courseSlug, setCourseSlug] = useState<string | undefined>(undefined);
  const [keptPlanId, setKeptPlanId] = useState<string | undefined>(undefined);
  const [setup, setSetup] = useState<RaceSetup>(EMPTY_SETUP);
  const [items, setItems] = useState<PackItem[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [weather, setWeather] = useState<{ busy: boolean; text: string; error: boolean }>({ busy: false, text: '', error: false });
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const [chatError, setChatError] = useState('');
  const [copied, setCopied] = useState(false);
  const log = useRef<HTMLDivElement>(null);

  // The list lives on this device only.
  useEffect(() => {
    // A storage that throws, or old data, gives no saved list. The race of the plan still applies.
    let saved: Saved | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Saved | null;
    } catch {
      saved = null;
    }
    try {
      let next: RaceSetup = saved?.setup ? { ...EMPTY_SETUP, ...saved.setup } : EMPTY_SETUP;
      let plan = typeof saved?.planId === 'string' ? saved.planId : undefined;
      let course = typeof saved?.courseSlug === 'string' ? saved.courseSlug : undefined;
      if (preset) {
        const hasList = Array.isArray(saved?.items) && saved.items.length > 0;
        if (plan === preset.planId) {
          // The list of this plan. A race that the plan got after the list started brings its aid stations one time.
          // The goal stays, and a race that the runner picked by hand after that is not replaced.
          if (preset.race && saved?.courseSlug !== preset.race.slug) {
            // A goal that the runner typed stays. The default goal is no choice of the runner: the race gives a better one.
            const applied = withPreset(next, preset);
            next = { ...applied, goalHours: next.goalHours && next.goalHours !== EMPTY_SETUP.goalHours ? next.goalHours : applied.goalHours };
            course = preset.race.slug;
          } else if (!next.date && preset.date) next = { ...next, date: preset.date };
        } else if (!hasList) {
          next = withPreset(next, preset);
          plan = preset.planId;
          course = preset.race?.slug;
        } else if (saved?.keptPlanId !== preset.planId) {
          setOfferPlan(true);
        }
      }
      setSetup(next);
      setPlanId(plan);
      setCourseSlug(course);
      setKeptPlanId(typeof saved?.keptPlanId === 'string' ? saved.keptPlanId : undefined);
      if (Array.isArray(saved?.items)) setItems(saved.items.map((item) => ({ ...item, crew: item.crew ?? '' })));
      if (Array.isArray(saved?.chat)) setChat(saved.chat);
    } catch {
      // No storage, or old data: start fresh.
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ setup, items, chat: chat.slice(-40), ...(planId ? { planId } : {}), ...(courseSlug ? { courseSlug } : {}), ...(keptPlanId ? { keptPlanId } : {}) } satisfies Saved));
    } catch {
      // Private mode or storage full: the page still works.
    }
  }, [loaded, setup, items, chat, planId, courseSlug, keptPlanId]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [chat, asking]);

  const race = races.find((r) => r.slug === setup.raceSlug);
  const analysis = useMemo(() => (race ? analyzeStops(race.stops) : null), [race]);
  const insights = useMemo(() => raceInsights(setup), [setup]);
  const suggested = suggestedStockKey(setup);

  const patch = (changes: Partial<RaceSetup>) => setSetup((current) => ({ ...current, ...changes }));

  function pickRace(slug: string) {
    const picked = races.find((r) => r.slug === slug);
    setWeather({ busy: false, text: '', error: false });
    if (picked) setSetup((current) => ({ ...setupFromRace(picked, current), highF: null, lowF: null, rainChance: null }));
    else patch({ raceSlug: '', raceName: '', location: '' });
  }

  async function getWeather(target: RaceSetup = setup) {
    if (!target.date) return setWeather({ busy: false, text: 'Add the race date first.', error: true });
    const mapped = races.find((r) => r.slug === target.raceSlug);
    const query = mapped
      ? `lat=${mapped.lat}&lon=${mapped.lon}`
      : `place=${encodeURIComponent(target.location)}`;
    setWeather({ busy: true, text: '', error: false });
    try {
      const res = await fetch(`/api/packing/weather?date=${target.date}&${query}`);
      const data = await res.json();
      if (!res.ok) return setWeather({ busy: false, text: data.error ?? 'Could not get the weather.', error: true });
      patch({ highF: data.highF, lowF: data.lowF, rainChance: data.rainChance });
      const place = data.place ? ` for ${data.place}` : '';
      setWeather({
        busy: false,
        error: false,
        text:
          data.source === 'forecast'
            ? `This is the forecast${place}.`
            : `This is the average of the same week in the last ${data.years} years${place}. The range was ${data.recordLowF}°F to ${data.recordHighF}°F, so pack for both ends.`,
      });
    } catch {
      setWeather({ busy: false, text: 'Could not get the weather. Type the temperatures in.', error: true });
    }
  }

  function pickStock(key: string, show = false) {
    if (items.length && !window.confirm('Replace your current list with this stock list?')) return;
    setItems(buildList(key, setup));
    if (show) document.getElementById('pack-sheet')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const editItem = (id: string, changes: Partial<PackItem>) =>
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...changes } : item)));

  function addItem(category: string) {
    setItems((current) => {
      if (current.length >= MAX_ITEMS) return current;
      const index = current.map((item) => item.category).lastIndexOf(category);
      const item: PackItem = { id: newItemId(), category, name: '', count: '1', vest: '', wear: '', dropBag: '', crew: '' };
      const next = [...current];
      next.splice(index < 0 ? next.length : index + 1, 0, item);
      return next;
    });
  }

  const fileName = `${(setup.raceName || 'ultra').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-packing-list`;

  function download() {
    const bytes = xlsxFile('Packing list', sheetRows(items), [16, 9, 34, 8, 8, 10, 8, 60]);
    const blob = new Blob([bytes.slice().buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copy() {
    const tsv = sheetRows(items)
      .map((row) => row.map((value) => value.replace(/[\t\n]+/g, ' ')).join('\t'))
      .join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // The browser blocked the clipboard: the download still works.
    }
  }

  type ChatReply = { reply?: string; ops?: PackOp[]; setup?: Partial<RaceSetup>; error?: string };

  async function ask(body: { setup: RaceSetup; items: PackItem[]; history: ChatMessage[]; message: string }) {
    const res = await fetch('/api/packing/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, history: body.history.map(({ role, content }) => ({ role, content })) }),
    });
    const data = (await res.json()) as ChatReply;
    return res.ok && data.reply ? data : { error: data.error ?? 'Could not get an answer. Try again.' };
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || asking) return;
    setAsking(message);
    setDraft('');
    setChatError('');
    try {
      const data = await ask({ setup, items, history: chat, message });
      if (data.reply) {
        let reply = data.reply;
        let list = applyOps(items, data.ops ?? []);
        const changes: string[] = [];
        let fields = applySetupPatch(setup, data.setup ?? {}, races);
        if (fields.filled.length) changes.push(`Filled in ${fields.filled.join(', ')}`);

        // An empty list starts from the stock list that fits the race. Then the AI fits it to the runner.
        // The race can be known already (from the plan), with no field to fill in the first answer.
        const known = fields.filled.length > 0 || !!fields.setup.raceSlug || !!fields.setup.raceName;
        if (!items.length && known && fields.setup.distanceMi > 0) {
          const stock = STOCK_LISTS.find((entry) => entry.key === suggestedStockKey(fields.setup)) ?? STOCK_LISTS[0];
          list = { items: buildList(stock.key, fields.setup), changes: [`Loaded the ${stock.name} stock list`] };
          const second = await ask({
            setup: fields.setup,
            items: list.items,
            history: [...chat, { role: 'user', content: message }, { role: 'assistant', content: reply }],
            message: `(From the app, not the runner: the list was empty, so the app loaded the ${stock.name} stock list and fitted it to the race. Change it now to match everything that the runner said so far. Then tell the runner in one or two sentences what the list is and what you changed, and ask your next question.)`,
          }).catch(() => null);
          if (second?.reply) {
            reply = second.reply;
            const fitted = applyOps(list.items, second.ops ?? []);
            list = { items: fitted.items, changes: [...list.changes, ...fitted.changes] };
            const more = applySetupPatch(fields.setup, second.setup ?? {}, races);
            fields = { setup: more.setup, filled: fields.filled };
          }
        }

        setItems(list.items);
        if (fields.setup !== setup) setSetup(fields.setup);
        // With a date and a place, the weather can come without another click.
        const placed = fields.setup.raceSlug || fields.setup.location;
        if (changes.length && fields.setup.date && placed && fields.setup.highF === null) void getWeather(fields.setup);
        setChat((current) => [
          ...current,
          { role: 'user', content: message },
          { role: 'assistant', content: reply, changes: [...changes, ...list.changes] },
        ]);
      } else {
        setChatError(data.error ?? 'Could not get an answer. Try again.');
        setDraft(message);
      }
    } catch {
      setChatError('Could not get an answer. Try again.');
      setDraft(message);
    }
    setAsking(null);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(draft);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send(draft);
    }
  }

  function startOver() {
    if (!window.confirm('Clear the list, the race and the chat?')) return;
    // With a plan, the list starts again from the race of the plan.
    setSetup(preset ? withPreset(EMPTY_SETUP, preset) : EMPTY_SETUP);
    setPlanId(preset?.planId);
    setCourseSlug(preset?.race?.slug);
    setOfferPlan(false);
    setItems([]);
    setChat([]);
    setWeather({ busy: false, text: '', error: false });
  }

  const categories = [
    ...PACK_CATEGORIES,
    ...new Set(items.map((item) => item.category).filter((c) => !(PACK_CATEGORIES as readonly string[]).includes(c))),
  ];
  const shownChat = asking ? [...chat, { role: 'user' as const, content: asking }] : chat;
  const numberField = (
    label: string,
    value: number | null,
    onChange: (value: string) => void,
    props: { min?: number; max?: number; step?: number; placeholder?: string } = {}
  ) => (
    <label className="pack-label">
      {label}
      <input
        className="pack-input"
        type="number"
        inputMode="decimal"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        {...props}
      />
    </label>
  );

  return (
    <div className="pack-page">
      <style>{CSS}</style>
      <HubBar tab="packing" width={1240} />
      <div className="pack-wrap">
        <h1 style={{ margin: '16px 0 4px', fontFamily: '"Bebas Neue", sans-serif', fontSize: 44, lineHeight: 1, letterSpacing: '0.03em', fontWeight: 400 }}>
          Ultra packing list
        </h1>
        <p style={{ margin: '0 0 12px', color: 'var(--c-muted)', maxWidth: 720 }}>
          Tell the AI about your race, or start from a stock list. The list is a spreadsheet that you can edit here and
          download. It stays on this device. No sign-up.
        </p>
        <nav className="pack-stock-links" aria-label="Stock lists">
          Stock lists:
          {STOCK_LISTS.map((list) => (
            <button key={list.key} type="button" className="pack-btn" title={list.detail} onClick={() => pickStock(list.key, true)}>
              {list.name}
            </button>
          ))}
        </nav>

        <div className="pack-grid">
          <section className="pack-card pack-chat" aria-labelledby="pack-chat">
            <span className="pack-badge">Start here</span>
            <h2 id="pack-chat" className="pack-h2" style={{ fontSize: '2rem' }}>Tell the AI about your race</h2>
            <div
              ref={log}
              role="log"
              aria-label="Chat about your packing list"
              tabIndex={0}
              style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: 'min(52vh, 480px)', overflowY: 'auto', marginBottom: '1rem' }}
            >
              <p style={{ margin: 0, color: 'var(--c-soft)' }}>
                Tell me your race, the date and your goal time, or paste a link to the race website or to your training
                plan. I fill in the race details for you and build the list. Then tell me what you like to eat and what
                worries you, and I change the list as we talk.
              </p>
              {shownChat.map((message, index) => (
                <div
                  key={index}
                  style={{
                    alignSelf: message.role === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '90%',
                    background: message.role === 'user' ? 'var(--c-line)' : 'transparent',
                    borderRadius: 8,
                    padding: message.role === 'user' ? '0.5rem 0.75rem' : 0,
                    color: message.role === 'user' ? 'var(--c-text)' : 'var(--c-soft)',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {message.content}
                  {!!message.changes?.length && (
                    <span style={{ display: 'block', marginTop: 6, fontSize: '0.8rem', color: 'var(--c-accent-text)' }}>
                      {message.changes.slice(0, 8).join(' · ')}
                      {message.changes.length > 8 && ` · and ${message.changes.length - 8} more`}
                    </span>
                  )}
                </div>
              ))}
              {asking && <p style={{ color: 'var(--c-muted)', margin: 0 }}>Thinking…</p>}
            </div>

            {!chat.length && !asking && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                {STARTERS.map((starter) => (
                  <button key={starter} type="button" className="pack-btn" style={{ fontWeight: 400, fontSize: '0.82rem', padding: '0.35rem 0.6rem' }} onClick={() => void send(starter)}>
                    {starter}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={onSubmit} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end' }}>
              <textarea
                className="pack-input"
                aria-label="Your message"
                rows={3}
                maxLength={MAX_MESSAGE_CHARS}
                value={draft}
                placeholder="My race is… or paste the race website link"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                style={{ flex: 1, minWidth: 0, resize: 'vertical' }}
              />
              <button type="submit" className="pack-btn pack-btn-main" disabled={!!asking || !draft.trim()}>
                Send
              </button>
            </form>
            {chatError && (
              <p role="alert" style={{ color: 'var(--c-bad-text)', fontSize: '0.9rem', margin: '0.75rem 0 0' }}>
                {chatError}
              </p>
            )}
            {chat.length > 0 && !asking && (
              <button type="button" className="pack-link" style={{ marginTop: 12 }} onClick={() => setChat([])}>
                Clear chat
              </button>
            )}
          </section>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 24, minWidth: 0 }}>
            <section className="pack-card" aria-labelledby="pack-race">
              <h2 id="pack-race" className="pack-h2">1. Your race</h2>
              {preset && offerPlan && (
                <div role="group" aria-label="Use the race of your plan?" style={{ border: '1px solid var(--c-line-strong)', borderRadius: 8, padding: '0.75rem', marginBottom: '0.75rem', display: 'grid', gap: '0.5rem' }}>
                  <span>
                    This device already has a packing list. Your plan is for <strong>{preset.raceName}</strong>
                    {preset.date ? ` on ${preset.date}` : ''}.
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="pack-btn pack-btn-main"
                      onClick={() => {
                        setSetup((current) => withPreset(current, preset));
                        setPlanId(preset.planId);
                        setCourseSlug(preset.race?.slug);
                        setOfferPlan(false);
                        setWeather({ busy: false, text: '', error: false });
                      }}
                    >
                      Use my plan&apos;s race
                    </button>
                    <button
                      type="button"
                      className="pack-btn"
                      onClick={() => {
                        // The answer is kept, so the question does not come back on each visit.
                        setKeptPlanId(preset.planId);
                        setOfferPlan(false);
                      }}
                    >
                      Keep this list
                    </button>
                  </div>
                </div>
              )}
              {preset && !offerPlan && planId === preset.planId && (
                <p style={{ margin: '0 0 0.75rem', color: 'var(--c-muted)', fontSize: '0.9rem' }}>
                  From your plan: {preset.raceName}
                  {preset.date ? `, ${preset.date}` : ''}
                  {preset.race
                    ? setup.raceSlug === preset.race.slug
                      ? `, with the ${preset.race.stops.length} stops of the course`
                      : '. This list uses another race now.'
                    : '. Pick your race on the Visualize tab to add its aid stations here.'}
                </p>
              )}
              <div className="pack-fields">
                <label className="pack-label" style={{ gridColumn: '1 / -1' }}>
                  Race
                  <select className="pack-input" value={setup.raceSlug} onChange={(e) => pickRace(e.target.value)}>
                    <option value="">Another race (type the details in)</option>
                    {races.map((r) => (
                      <option key={r.slug} value={r.slug}>
                        {r.name} · {r.distance} mi · {r.location}
                      </option>
                    ))}
                  </select>
                </label>
                {!race && (
                  <>
                    <label className="pack-label">
                      Race name
                      <input className="pack-input" value={setup.raceName} maxLength={120} onChange={(e) => patch({ raceName: e.target.value })} />
                    </label>
                    <label className="pack-label">
                      Nearest town
                      <input className="pack-input" value={setup.location} maxLength={100} placeholder="Leadville, CO" onChange={(e) => patch({ location: e.target.value })} />
                    </label>
                    {numberField('Distance (miles)', setup.distanceMi, (v) => patch({ distanceMi: Number(v) || 0 }), { min: 1 })}
                    {numberField('Climb (feet)', setup.climbFt || null, (v) => patch({ climbFt: Number(v) || 0 }), { min: 0 })}
                  </>
                )}
                <label className="pack-label">
                  Race date
                  <input className="pack-input" type="date" value={setup.date} onChange={(e) => patch({ date: e.target.value })} />
                </label>
                <label className="pack-label">
                  Start time
                  <input className="pack-input" type="time" value={setup.startTime} onChange={(e) => patch({ startTime: e.target.value || '06:00' })} />
                </label>
                {numberField('Goal finish time (hours)', setup.goalHours, (v) => patch({ goalHours: Number(v) || 0 }), { min: 1, step: 0.5 })}
                {numberField('Longest gap between aid (miles)', setup.longestGapMi, (v) => patch({ longestGapMi: Number(v) || 0 }), { min: 0, step: 0.1 })}
                {numberField('Drop bag places', setup.dropBagCount, (v) => patch({ dropBagCount: Math.max(0, Math.round(Number(v) || 0)) }), { min: 0 })}
              </div>

              {race && analysis && (
                <p style={{ margin: '12px 0 0', color: 'var(--c-muted)', fontSize: '0.9rem' }}>
                  From the{' '}
                  <a href={`/race/${race.slug}`} style={{ color: 'var(--c-soft)' }}>
                    course map
                  </a>
                  : {race.distance} miles, {race.climb.toLocaleString('en-US')} ft of climb, {race.limitHours > 0 ? `a ${race.limitHours} hour limit and ` : ''}
                  {analysis.aidCount} aid station visits. The longest gap is {analysis.longestGapMi} miles,{' '}
                  {analysis.longestGapFrom === analysis.longestGapTo
                    ? `out and back from ${analysis.longestGapFrom}`
                    : `from ${analysis.longestGapFrom} to ${analysis.longestGapTo}`}
                  .
                  {analysis.dropBagStops.length > 0 &&
                    ` Drop bags: ${analysis.dropBagStops.map((stop) => `${stop.name} (mile ${stop.dist})`).join(', ')}.`}
                </p>
              )}

              <h3 style={{ margin: '18px 0 8px', fontSize: '0.95rem' }}>Expected weather</h3>
              <div className="pack-fields">
                {numberField('High (°F)', setup.highF, (v) => patch({ highF: numberOrNull(v) }))}
                {numberField('Low (°F)', setup.lowF, (v) => patch({ lowF: numberOrNull(v) }))}
                {numberField('Chance of rain (%)', setup.rainChance, (v) => patch({ rainChance: numberOrNull(v) }), { min: 0, max: 100 })}
                <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                  <button type="button" className="pack-btn" style={{ width: '100%' }} onClick={() => void getWeather()} disabled={weather.busy}>
                    {weather.busy ? 'Looking…' : 'Get expected weather'}
                  </button>
                </div>
              </div>
              {weather.text && (
                <p role={weather.error ? 'alert' : 'status'} style={{ margin: '8px 0 0', fontSize: '0.85rem', color: weather.error ? 'var(--c-bad-text)' : 'var(--c-muted)' }}>
                  {weather.text}
                </p>
              )}

              <div className="pack-fields" style={{ marginTop: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))' }}>
                <label className="pack-label">
                  Gear that the race requires (one item per line)
                  <textarea
                    className="pack-input"
                    rows={3}
                    maxLength={2000}
                    value={setup.requiredGear}
                    placeholder={'Waterproof jacket\nEmergency blanket\nWhistle'}
                    onChange={(e) => patch({ requiredGear: e.target.value })}
                  />
                </label>
                <label className="pack-label">
                  Food and personal preferences
                  <textarea
                    className="pack-input"
                    rows={3}
                    maxLength={2000}
                    value={setup.preferences}
                    placeholder="No gels. I like real food after mile 30. I run cold at night."
                    onChange={(e) => patch({ preferences: e.target.value })}
                  />
                </label>
              </div>

              <h3 style={{ margin: '18px 0 8px', fontSize: '0.95rem' }}>What this race means for your pack</h3>
              <dl style={{ margin: 0, display: 'grid', gap: 8 }}>
                {insights.map((insight) => (
                  <div key={insight.title} style={{ display: 'grid', gridTemplateColumns: '84px minmax(0, 1fr)', gap: 8, fontSize: '0.92rem' }}>
                    <dt style={{ color: 'var(--c-accent-text)', fontWeight: 600 }}>{insight.title}</dt>
                    <dd style={{ margin: 0, color: 'var(--c-soft)' }}>{insight.text}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="pack-card" aria-labelledby="pack-stock">
              <h2 id="pack-stock" className="pack-h2">2. Start from a stock list</h2>
              <p style={{ margin: '0 0 12px', color: 'var(--c-muted)', fontSize: '0.9rem' }}>
                Each list changes to fit the race above: water for the longest gap, lights for the night, layers for the
                weather, and the gear that the race requires.
              </p>
              <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' }}>
                {STOCK_LISTS.map((list) => (
                  <button
                    key={list.key}
                    type="button"
                    className="pack-btn"
                    onClick={() => pickStock(list.key)}
                    style={{ textAlign: 'left', borderColor: list.key === suggested ? ORANGE : 'var(--c-line-strong)' }}
                  >
                    {list.name}
                    {list.key === suggested && <span style={{ color: 'var(--c-accent-text)', fontWeight: 500 }}> · best fit</span>}
                    <span style={{ display: 'block', fontWeight: 400, fontSize: '0.8rem', color: 'var(--c-muted)' }}>{list.detail}</span>
                  </button>
                ))}
              </div>
            </section>

            <section aria-labelledby="pack-sheet">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <h2 id="pack-sheet" className="pack-h2" style={{ margin: 0 }}>
                  3. Your packing list{items.length > 0 && <span style={{ color: 'var(--c-faint)' }}> · {items.length} items</span>}
                </h2>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button type="button" className="pack-btn pack-btn-main" onClick={download} disabled={!items.length}>
                    Download spreadsheet
                  </button>
                  <button type="button" className="pack-btn" onClick={copy} disabled={!items.length}>
                    {copied ? 'Copied. Paste in a sheet.' : 'Copy for Google Sheets'}
                  </button>
                </div>
              </div>
              <div className="pack-sheet">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 64, textAlign: 'center' }}>Count</th>
                      <th style={{ width: '30%' }}>Item</th>
                      <th style={{ width: 64, textAlign: 'center' }}>Vest</th>
                      <th style={{ width: 64, textAlign: 'center' }}>Wear</th>
                      <th style={{ width: 84, textAlign: 'center' }}>Drop bag</th>
                      <th style={{ width: 64, textAlign: 'center' }}>Crew</th>
                      <th style={{ width: 56, textAlign: 'center' }} title="The race rules require this item">Req.</th>
                      <th>Note</th>
                      <th style={{ width: 34 }}><span style={{ position: 'absolute', left: -9999 }}>Remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((category) => {
                      const group = items.filter((item) => item.category === category);
                      return [
                        <tr key={category} className="pack-cat">
                          <td colSpan={9}>
                            {category}{' '}
                            <button type="button" className="pack-link" style={{ marginLeft: 8, fontFamily: 'system-ui, sans-serif', letterSpacing: 0 }} onClick={() => addItem(category)}>
                              + Add item
                            </button>
                          </td>
                        </tr>,
                        ...group.map((item) => (
                          <tr key={item.id} style={item.required ? { background: 'color-mix(in srgb, var(--c-accent) 8%, transparent)' } : undefined}>
                            {(['count', 'name', 'vest', 'wear', 'dropBag', 'crew'] as const).map((field) => (
                              <td key={field}>
                                <input
                                  className={`pack-cell${field === 'name' ? '' : ' num'}`}
                                  aria-label={`${field === 'dropBag' ? 'drop bag' : field} for ${item.name || 'new item'}`}
                                  value={item[field]}
                                  maxLength={field === 'name' ? 120 : 20}
                                  placeholder={field === 'name' ? 'Item' : ''}
                                  onChange={(e) => editItem(item.id, { [field]: e.target.value })}
                                />
                              </td>
                            ))}
                            <td style={{ textAlign: 'center' }}>
                              <input
                                type="checkbox"
                                aria-label={`${item.name || 'new item'} is required by the race`}
                                checked={!!item.required}
                                onChange={(e) => editItem(item.id, { required: e.target.checked })}
                                style={{ accentColor: ORANGE, width: 16, height: 16 }}
                              />
                            </td>
                            <td>
                              <input
                                className="pack-cell"
                                aria-label={`note for ${item.name || 'new item'}`}
                                value={item.note ?? ''}
                                maxLength={240}
                                title={item.note}
                                style={{ color: 'var(--c-muted)', fontSize: '0.85rem' }}
                                onChange={(e) => editItem(item.id, { note: e.target.value })}
                              />
                            </td>
                            <td>
                              <button
                                type="button"
                                className="pack-x"
                                aria-label={`Remove ${item.name || 'new item'}`}
                                onClick={() => setItems((current) => current.filter((i) => i.id !== item.id))}
                              >
                                ×
                              </button>
                            </td>
                          </tr>
                        )),
                      ];
                    })}
                  </tbody>
                </table>
              </div>
              {!items.length && (
                <p style={{ margin: '10px 0 0', color: 'var(--c-muted)', fontSize: '0.9rem' }}>
                  The list is empty. Pick a stock list above, or ask the chat to build one.
                </p>
              )}
              <button type="button" className="pack-link" style={{ marginTop: 12 }} onClick={startOver}>
                Start over
              </button>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
