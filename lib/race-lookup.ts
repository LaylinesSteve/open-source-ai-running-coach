import { geminiGenerate } from '@/lib/gemini';
import { futureDate } from '@/lib/plan-setup';

/** What a web search found about a race. Only checked values are kept. */
export interface RaceLookup {
  name: string;
  /** YYYY-MM-DD of the next edition, or '' when it is not known. */
  date: string;
  location: string;
  distances: string[];
  /** The official website, kept only when it opened. */
  website: string;
  notes: string;
}

function line(text: string, label: string): string {
  const m = new RegExp(`^\\s*\\**${label}\\**\\s*:\\s*(.+)$`, 'im').exec(text);
  const v = m?.[1].replace(/^\*+\s*/, '').replace(/\s*\*+$/, '').trim() ?? '';
  return /^(unknown|none|n\/a|not (found|known|announced))\.?$/i.test(v) ? '' : v;
}

/** True when the page opens. Race sites that refuse a server request are left out. */
async function opens(url: string): Promise<boolean> {
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return false;
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OpenRunningCoach/1.0)' },
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Read the answer lines. Exported for tests. */
export function parseRaceLookup(text: string, today: string): RaceLookup | null {
  if (!text.trim() || /^\s*NOT FOUND\s*$/im.test(text)) return null;
  const name = line(text, 'NAME').slice(0, 120);
  if (!name) return null;
  return {
    name,
    date: futureDate(line(text, 'DATE').slice(0, 10), today),
    location: line(text, 'LOCATION').slice(0, 120),
    distances: line(text, 'DISTANCES')
      .split(/\s*[,;]\s*/)
      .map((d) => d.trim())
      .filter(Boolean)
      .slice(0, 8),
    website: line(text, 'WEBSITE').replace(/[).,]+$/, '').slice(0, 300),
    notes: line(text, 'NOTES').slice(0, 300),
  };
}

/**
 * Look up a race with Gemini and Google Search: its next date, place,
 * distances and website. Returns null when the race is not found.
 */
export async function lookUpRace(query: string, today: string): Promise<RaceLookup | null> {
  const prompt = `Use Google Search to look up this running race: "${query.slice(0, 200)}".
Today is ${today}. Find the next edition of the race on or after today.

Answer with exactly these six lines and nothing else:
NAME: the official race name
DATE: the date of the next edition as YYYY-MM-DD, or unknown if it is not announced
LOCATION: city, region, country
DISTANCES: the race distances on offer, separated by commas, for example 50 Mile, 50K, Marathon
WEBSITE: the official race website URL, or unknown
NOTES: one short sentence of facts useful for training, for example surface, total climb or time limit, or none

Use only facts from the search results. If you cannot find this race, answer only: NOT FOUND`;

  const data = await geminiGenerate({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0 },
  });
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? '')
    .join('')
    .trim();
  const found = parseRaceLookup(text, today);
  if (!found) return null;
  return { ...found, website: found.website && (await opens(found.website)) ? found.website : '' };
}
