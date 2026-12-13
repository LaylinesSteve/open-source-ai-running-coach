'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import Link from 'next/link';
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
  type RaceFacts,
  type RaceSetup,
} from '@/lib/packing';
import { xlsxFile } from '@/lib/packing-xlsx';

const STORAGE_KEY = 'packing-list';
const MAX_MESSAGE_CHARS = 2000;
const ORANGE = '#e85d04';

type ChatMessage = { role: 'user' | 'assistant'; content: string; changes?: string[] };
type Saved = { setup: RaceSetup; items: PackItem[]; chat: ChatMessage[] };

const STARTERS = [
  'I’m running the Leadville 100 on August 21. My goal is 28 hours.',
  'Build my list for this race',
  'I can’t eat gels. What should I carry?',
  'My crew meets me at every crew stop',
];

const CSS = `
.pack-page { min-height: 100vh; background: #0a0a0a; color: #f5f5f5; line-height: 1.5; }
.pack-wrap { max-width: 1240px; margin: 0 auto; padding: 1rem 1rem 3rem; }
.pack-grid { display: grid; gap: 24px; align-items: start; }
@media (min-width: 1080px) {
  .pack-grid { grid-template-columns: 400px minmax(0, 1fr); }
  .pack-chat { position: sticky; top: 16px; }
}
.pack-card.pack-chat { border: 2px solid ${ORANGE}; background: linear-gradient(180deg, rgba(232, 93, 4, 0.14), #141414 140px); box-shadow: 0 0 0 4px rgba(232, 93, 4, 0.12), 0 12px 40px rgba(232, 93, 4, 0.18); }
.pack-badge { display: inline-block; margin-bottom: 8px; padding: 2px 10px; border-radius: 999px; background: ${ORANGE}; color: #fff; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
.pack-stock-links { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 20px; font-size: 0.9rem; color: #a3a3a3; }
.pack-card { background: #141414; border: 1px solid #262626; border-radius: 10px; padding: 1rem; }
.pack-h2 { margin: 0 0 12px; font-family: 'Bebas Neue', sans-serif; font-weight: 400; font-size: 1.6rem; letter-spacing: 0.03em; line-height: 1; }
.pack-fields { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); }
.pack-label { display: flex; flex-direction: column; gap: 4px; font-size: 0.8rem; color: #a3a3a3; }
.pack-input { width: 100%; box-sizing: border-box; padding: 0.5rem 0.6rem; border-radius: 8px; border: 1px solid #333; background: #0a0a0a; color: #f5f5f5; font: inherit; font-size: 1rem; }
.pack-input:focus-visible, .pack-cell:focus-visible, .pack-btn:focus-visible { outline: 2px solid ${ORANGE}; outline-offset: 1px; }
.pack-btn { padding: 0.55rem 0.9rem; border-radius: 8px; border: 1px solid #333; background: #262626; color: #f5f5f5; font: inherit; font-size: 0.9rem; font-weight: 600; cursor: pointer; }
.pack-btn:disabled { opacity: 0.6; cursor: default; }
.pack-btn-main { background: ${ORANGE}; border-color: ${ORANGE}; color: #fff; }
.pack-link { padding: 0; border: none; background: none; color: #a3a3a3; font: inherit; font-size: 0.85rem; text-decoration: underline; cursor: pointer; }
.pack-sheet { overflow-x: auto; border: 1px solid #262626; border-radius: 10px; background: #101010; }
.pack-sheet table { width: 100%; min-width: 780px; border-collapse: collapse; font-size: 0.92rem; }
.pack-sheet th { position: sticky; top: 0; text-align: left; padding: 8px 6px; background: #1c1c1c; color: #a3a3a3; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; border-bottom: 1px solid #333; }
.pack-sheet td { padding: 0; border-bottom: 1px solid #1f1f1f; border-right: 1px solid #1f1f1f; }
.pack-sheet td:last-child { border-right: none; }
.pack-cell { width: 100%; box-sizing: border-box; padding: 7px 6px; border: none; background: transparent; color: #f5f5f5; font: inherit; }
.pack-cell.num { text-align: center; }
.pack-cat td { padding: 10px 8px 6px; background: #161616; font-family: 'Bebas Neue', sans-serif; font-size: 1.15rem; letter-spacing: 0.05em; color: ${ORANGE}; }
.pack-x { width: 100%; padding: 7px 0; border: none; background: none; color: #737373; font-size: 1rem; cursor: pointer; }
.pack-x:hover { color: #f87171; }
`;

function numberOrNull(value: string): number | null {
  return value.trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value);
}

export default function PackingClient({ races }: { races: RaceFacts[] }) {
  const [setup, setSetup] = useState<RaceSetup>(EMPTY_SETUP);
  const [items, setItems] = useState<PackItem[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [weather, setWeather] = useState<{ busy: boolean; text: string; error: boolean }>({ busy: false, text: '', error: false });
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const [chatError, setChatError] = useState('');
  const [copied, setCopied] = useState(false);
  // The key of a stock list that fits a new race distance better. The runner accepts or refuses it.
  const [offer, setOffer] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);

  // The list lives on this device only.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Saved | null;
      if (saved?.setup) setSetup({ ...EMPTY_SETUP, ...saved.setup });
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ setup, items, chat: chat.slice(-40) } satisfies Saved));
    } catch {
      // Private mode or storage full: the page still works.
    }
  }, [loaded, setup, items, chat]);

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
    setOffer(null);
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

  /** Loads a stock list for the race. Then the AI changes it to match what the runner said. */
  async function fitStock(key: string, target: RaceSetup, history: ChatMessage[], reason: string) {
    const stock = STOCK_LISTS.find((entry) => entry.key === key) ?? STOCK_LISTS[0];
    let list = buildList(stock.key, target);
    const changes = [`Loaded the ${stock.name} stock list`];
    let reply = '';
    let fitted = target;
    const second = await ask({
      setup: target,
      items: list,
      history,
      message: `(From the app, not the runner: ${reason}, so the app loaded the ${stock.name} stock list and fitted it to the race. Change it now to match everything that the runner said so far. Then tell the runner in one or two sentences what the list is and what you changed, and ask your next question.)`,
    }).catch(() => null);
    if (second?.reply) {
      reply = second.reply;
      const result = applyOps(list, second.ops ?? []);
      list = result.items;
      changes.push(...result.changes);
      fitted = applySetupPatch(target, second.setup ?? {}, races).setup;
    }
    return { items: list, changes, reply, setup: fitted, name: stock.name };
  }

  /** The runner accepted the stock list for the new distance. */
  async function switchStock() {
    if (!offer || asking) return;
    const key = offer;
    setOffer(null);
    setAsking('Load the stock list for this distance');
    setChatError('');
    try {
      const fitted = await fitStock(key, setup, chat, 'the race distance changed and the runner asked for the stock list for the new distance');
      setItems(fitted.items);
      if (fitted.setup !== setup) setSetup(fitted.setup);
      setChat((current) => [
        ...current,
        { role: 'user', content: `Load the ${fitted.name} stock list.` },
        { role: 'assistant', content: fitted.reply || `I loaded the ${fitted.name} stock list and fitted it to your race.`, changes: fitted.changes },
      ]);
    } catch {
      setChatError('Could not load the list. Try again.');
      setOffer(key);
    }
    setAsking(null);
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
        if (!items.length && fields.filled.length && fields.setup.distanceMi > 0) {
          const fitted = await fitStock(
            suggestedStockKey(fields.setup),
            fields.setup,
            [...chat, { role: 'user', content: message }, { role: 'assistant', content: reply }],
            'the list was empty',
          );
          list = { items: fitted.items, changes: fitted.changes };
          if (fitted.reply) reply = fitted.reply;
          fields = { setup: fitted.setup, filled: fields.filled };
        }

        // A new distance can need a different stock list. The runner decides, because the list has their changes.
        const nextKey = suggestedStockKey(fields.setup);
        const newDistance = fields.setup.distanceMi !== setup.distanceMi && nextKey !== suggestedStockKey(setup);
        setOffer(items.length && newDistance ? nextKey : null);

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
    setSetup(EMPTY_SETUP);
    setItems([]);
    setChat([]);
    setOffer(null);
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
      <div className="pack-wrap">
        <Link
          href="/"
          style={{ display: 'inline-block', padding: '10px 18px', background: '#262626', color: '#f5f5f5', borderRadius: 8, fontSize: '0.9rem', textDecoration: 'none', fontWeight: 500 }}
        >
          ← Home
        </Link>
        <h1 style={{ margin: '16px 0 4px', fontFamily: '"Bebas Neue", sans-serif', fontSize: 44, lineHeight: 1, letterSpacing: '0.03em', fontWeight: 400 }}>
          Ultra packing list
        </h1>
        <p style={{ margin: '0 0 12px', color: '#a3a3a3', maxWidth: 720 }}>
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
              <p style={{ margin: 0, color: '#d4d4d4' }}>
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
                    background: message.role === 'user' ? '#262626' : 'transparent',
                    borderRadius: 8,
                    padding: message.role === 'user' ? '0.5rem 0.75rem' : 0,
                    color: message.role === 'user' ? '#f5f5f5' : '#d4d4d4',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {message.content}
                  {!!message.changes?.length && (
                    <span style={{ display: 'block', marginTop: 6, fontSize: '0.8rem', color: ORANGE }}>
                      {message.changes.slice(0, 8).join(' · ')}
                      {message.changes.length > 8 && ` · and ${message.changes.length - 8} more`}
                    </span>
                  )}
                </div>
              ))}
              {asking && <p style={{ color: '#a3a3a3', margin: 0 }}>Thinking…</p>}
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

            {offer && !asking && (
              <div style={{ border: '1px solid #e85d04', borderRadius: 8, padding: '0.6rem 0.75rem', marginBottom: 12, fontSize: '0.9rem' }}>
                <p style={{ margin: '0 0 8px' }}>
                  Your race distance changed. The {STOCK_LISTS.find((entry) => entry.key === offer)?.name} stock list fits it better. It replaces your current list, and I fit it to what you told me.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button type="button" className="pack-btn pack-btn-main" onClick={() => void switchStock()}>
                    Load the {STOCK_LISTS.find((entry) => entry.key === offer)?.name} list
                  </button>
                  <button type="button" className="pack-btn" onClick={() => setOffer(null)}>
                    Keep my list
                  </button>
                </div>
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
              <p role="alert" style={{ color: '#f87171', fontSize: '0.9rem', margin: '0.75rem 0 0' }}>
                {chatError}
              </p>
            )}
            {chat.length > 0 && !asking && (
              <button type="button" className="pack-link" style={{ marginTop: 12 }} onClick={() => setChat([])}>
                Clear chat
              </button>
            )}
          </section>

          <div style={{ display: 'grid', gap: 24, minWidth: 0 }}>
            <section className="pack-card" aria-labelledby="pack-race">
              <h2 id="pack-race" className="pack-h2">1. Your race</h2>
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
                <p style={{ margin: '12px 0 0', color: '#a3a3a3', fontSize: '0.9rem' }}>
                  From the{' '}
                  <a href={`/race/${race.slug}`} style={{ color: '#d4d4d4' }}>
                    course map
                  </a>
                  : {race.distance} miles, {race.climb.toLocaleString('en-US')} ft of climb, a {race.limitHours} hour limit and{' '}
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
                <p role={weather.error ? 'alert' : 'status'} style={{ margin: '8px 0 0', fontSize: '0.85rem', color: weather.error ? '#f87171' : '#a3a3a3' }}>
                  {weather.text}
                </p>
              )}

              <div className="pack-fields" style={{ marginTop: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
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
                    <dt style={{ color: ORANGE, fontWeight: 600 }}>{insight.title}</dt>
                    <dd style={{ margin: 0, color: '#d4d4d4' }}>{insight.text}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="pack-card" aria-labelledby="pack-stock">
              <h2 id="pack-stock" className="pack-h2">2. Start from a stock list</h2>
              <p style={{ margin: '0 0 12px', color: '#a3a3a3', fontSize: '0.9rem' }}>
                Each list changes to fit the race above: water for the longest gap, lights for the night, layers for the
                weather, and the gear that the race requires.
              </p>
              <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                {STOCK_LISTS.map((list) => (
                  <button
                    key={list.key}
                    type="button"
                    className="pack-btn"
                    onClick={() => pickStock(list.key)}
                    style={{ textAlign: 'left', borderColor: list.key === suggested ? ORANGE : '#333' }}
                  >
                    {list.name}
                    {list.key === suggested && <span style={{ color: ORANGE, fontWeight: 500 }}> · best fit</span>}
                    <span style={{ display: 'block', fontWeight: 400, fontSize: '0.8rem', color: '#a3a3a3' }}>{list.detail}</span>
                  </button>
                ))}
              </div>
            </section>

            <section aria-labelledby="pack-sheet">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <h2 id="pack-sheet" className="pack-h2" style={{ margin: 0 }}>
                  3. Your packing list{items.length > 0 && <span style={{ color: '#737373' }}> · {items.length} items</span>}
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
                          <tr key={item.id} style={item.required ? { background: 'rgba(232, 93, 4, 0.08)' } : undefined}>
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
                                style={{ color: '#a3a3a3', fontSize: '0.85rem' }}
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
                <p style={{ margin: '10px 0 0', color: '#a3a3a3', fontSize: '0.9rem' }}>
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
