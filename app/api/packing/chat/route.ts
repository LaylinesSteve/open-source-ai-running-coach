import { NextResponse } from 'next/server';
import RACES from '@/public/course/races/index.json';
import { GeminiLimitError } from '@/lib/gemini';
import { linkContext } from '@/lib/packing-link';
import { chatAboutPacking, type PackChatMessage } from '@/lib/packing-ai';
import { EMPTY_SETUP, MAX_ITEMS, type PackItem, type RaceSetup } from '@/lib/packing';

export const maxDuration = 60;

const MAX_MESSAGE_CHARS = 2000;
const MAX_MESSAGES_SENT = 20;

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function number(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function nullable(value: unknown, min: number, max: number): number | null {
  return value === null || value === undefined || value === '' ? null : number(value, 0, min, max);
}

/** The page keeps the list on the device and sends it with each message, so nothing from it is trusted. */
function readSetup(raw: unknown): RaceSetup {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    raceSlug: text(s.raceSlug, 40),
    raceName: text(s.raceName, 120),
    location: text(s.location, 120),
    distanceMi: number(s.distanceMi, EMPTY_SETUP.distanceMi, 1, 500),
    climbFt: number(s.climbFt, 0, 0, 100000),
    date: /^\d{4}-\d{2}-\d{2}$/.test(text(s.date, 10)) ? text(s.date, 10) : '',
    startTime: /^\d{1,2}:\d{2}$/.test(text(s.startTime, 5)) ? text(s.startTime, 5) : EMPTY_SETUP.startTime,
    goalHours: number(s.goalHours, EMPTY_SETUP.goalHours, 1, 200),
    longestGapMi: number(s.longestGapMi, EMPTY_SETUP.longestGapMi, 0, 100),
    dropBagCount: Math.round(number(s.dropBagCount, 0, 0, 20)),
    highF: nullable(s.highF, -60, 140),
    lowF: nullable(s.lowF, -60, 140),
    rainChance: nullable(s.rainChance, 0, 100),
    requiredGear: text(s.requiredGear, 2000),
    preferences: text(s.preferences, 2000),
  };
}

function readItems(raw: unknown): PackItem[] {
  if (!Array.isArray(raw)) return [];
  const items: PackItem[] = [];
  for (const entry of raw.slice(0, MAX_ITEMS)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const id = text(e.id, 20);
    const name = text(e.name, 120);
    if (!id || !name) continue;
    items.push({
      id,
      name,
      category: text(e.category, 40),
      count: text(e.count, 20),
      vest: text(e.vest, 20),
      wear: text(e.wear, 20),
      dropBag: text(e.dropBag, 20),
      crew: text(e.crew, 20),
      note: text(e.note, 240) || undefined,
      required: e.required === true || undefined,
    });
  }
  return items;
}

function readHistory(raw: unknown): PackChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const history: PackChatMessage[] = [];
  for (const entry of raw.slice(-MAX_MESSAGES_SENT)) {
    const e = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const content = text(e.content, MAX_MESSAGE_CHARS).trim();
    if (content && (e.role === 'user' || e.role === 'assistant')) history.push({ role: e.role, content });
  }
  // Gemini wants the first turn to be the runner's.
  while (history[0]?.role === 'assistant') history.shift();
  return history;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) return NextResponse.json({ error: 'Type a message first.' }, { status: 400 });
  if (message.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json({ error: 'That message is too long.' }, { status: 400 });
  }
  try {
    // Only the runner's own messages have links to read. The app's follow-up message has none.
    const linkText = await linkContext(message);
    const result = await chatAboutPacking(readSetup(body.setup), readItems(body.items), readHistory(body.history), message, RACES, new Date().toISOString().slice(0, 10), linkText);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof GeminiLimitError) return NextResponse.json({ error: e.message }, { status: 429 });
    console.error('Packing chat failed:', e instanceof Error ? e.message : 'unknown error');
    return NextResponse.json({ error: 'Could not get an answer. Try again.' }, { status: 502 });
  }
}
