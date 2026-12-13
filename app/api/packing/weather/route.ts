import { NextResponse } from 'next/server';
import { visitorKey } from '@/lib/gemini';
import { countAttempt } from '@/lib/store';

/**
 * The expected weather for a place and a date, from Open-Meteo (free, no key).
 * Within the forecast range it is the forecast. Otherwise it is the average of the same week in the last 5 years.
 */

const MAX_PER_HOUR = 40;
const FORECAST_DAYS = 14;
const YEARS = 5;
const DAILY = 'daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max';
const UNITS = 'temperature_unit=fahrenheit&precipitation_unit=inch&timezone=auto';

type Daily = {
  temperature_2m_max?: (number | null)[];
  temperature_2m_min?: (number | null)[];
  precipitation_sum?: (number | null)[];
  precipitation_probability_max?: (number | null)[];
};

async function getJson(url: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) }).catch(() => null);
  return res?.ok ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
}

const numbers = (values: (number | null)[] | undefined) => (values ?? []).filter((v): v is number => typeof v === 'number');
const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

function shiftDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const dateText = params.get('date') ?? '';
  const date = new Date(`${dateText}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText) || Number.isNaN(date.getTime())) {
    return NextResponse.json({ error: 'Add the race date first.' }, { status: 400 });
  }

  const visitor = await visitorKey();
  if (visitor && (await countAttempt(`packing:weather:${visitor}`, 3600)) > MAX_PER_HOUR) {
    return NextResponse.json({ error: 'Too many weather lookups. Try again in an hour.' }, { status: 429 });
  }

  let lat = Number(params.get('lat'));
  let lon = Number(params.get('lon'));
  let place = '';
  if (!params.get('lat') || !params.get('lon') || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    // "Leadville, CO" finds nothing, but "Leadville" does, so search by the town and prefer the named state.
    const [town, ...rest] = (params.get('place') ?? '').slice(0, 100).split(',').map((part) => part.trim());
    if (!town) return NextResponse.json({ error: 'Add the town of the race first.' }, { status: 400 });
    const found = await getJson(
      `https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&name=${encodeURIComponent(town)}`
    );
    const results = (found?.results ?? []) as Record<string, unknown>[];
    const hint = rest.join(' ').toLowerCase();
    const match =
      results.find((r) =>
        hint && [r.admin1, r.country, r.country_code].some((v) => typeof v === 'string' && (v.toLowerCase() === hint || abbreviates(hint, v)))
      ) ?? results[0];
    if (!match) return NextResponse.json({ error: 'Could not find that place. Try the nearest town.' }, { status: 404 });
    lat = Number(match.latitude);
    lon = Number(match.longitude);
    place = [match.name, match.admin1, match.country_code].filter(Boolean).join(', ');
  }
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: 'That place is not valid.' }, { status: 400 });
  }
  const where = `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}`;

  const today = new Date(`${isoDay(new Date())}T00:00:00Z`);
  const daysAhead = Math.round((date.getTime() - today.getTime()) / 86400000);
  if (daysAhead >= 0 && daysAhead <= FORECAST_DAYS) {
    const data = await getJson(
      `https://api.open-meteo.com/v1/forecast?${where}&${DAILY}&${UNITS}&start_date=${dateText}&end_date=${dateText}`
    );
    const daily = data?.daily as Daily | undefined;
    const high = numbers(daily?.temperature_2m_max)[0];
    const low = numbers(daily?.temperature_2m_min)[0];
    if (high !== undefined && low !== undefined) {
      return NextResponse.json({
        highF: Math.round(high),
        lowF: Math.round(low),
        rainChance: Math.round(numbers(daily?.precipitation_probability_max)[0] ?? 0),
        source: 'forecast',
        place,
      });
    }
  }

  // The same week in each of the last full years.
  // The archive is a few days behind, so use this year only when the race week is well in the past.
  let lastYear = today.getUTCFullYear();
  if (Date.UTC(lastYear, date.getUTCMonth(), date.getUTCDate()) > today.getTime() - 10 * 86400000) lastYear -= 1;
  const years = await Promise.all(
    Array.from({ length: YEARS }, (_, i) => {
      const day = new Date(Date.UTC(lastYear - i, date.getUTCMonth(), date.getUTCDate()));
      return getJson(
        `https://archive-api.open-meteo.com/v1/archive?${where}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&${UNITS}&start_date=${isoDay(shiftDays(day, -3))}&end_date=${isoDay(shiftDays(day, 3))}`
      );
    })
  );
  const highs = years.flatMap((y) => numbers((y?.daily as Daily | undefined)?.temperature_2m_max));
  const lows = years.flatMap((y) => numbers((y?.daily as Daily | undefined)?.temperature_2m_min));
  const rain = years.flatMap((y) => numbers((y?.daily as Daily | undefined)?.precipitation_sum));
  if (!highs.length || !lows.length) {
    return NextResponse.json({ error: 'Could not get the weather. Type the temperatures in.' }, { status: 502 });
  }
  return NextResponse.json({
    highF: Math.round(mean(highs)),
    lowF: Math.round(mean(lows)),
    // The share of days with rain that you would notice (0.04 inch or more).
    rainChance: rain.length ? Math.round((rain.filter((inches) => inches >= 0.04).length / rain.length) * 100) : null,
    recordHighF: Math.round(Math.max(...highs)),
    recordLowF: Math.round(Math.min(...lows)),
    source: 'history',
    years: YEARS,
    place,
  });
}

/** True when `hint` is the short form of a state name, such as "co" for "Colorado" or "wi" for "Wisconsin". */
function abbreviates(hint: string, name: string): boolean {
  const n = name.toLowerCase();
  if (hint.length !== 2 || n[0] !== hint[0]) return false;
  const words = n.split(' ');
  return words.length > 1 ? words[1][0] === hint[1] : n.slice(1).includes(hint[1]);
}
