import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Metadata } from 'next';
import RACES from '@/public/course/races/index.json';
import type { RaceFacts } from '@/lib/packing';
import PackingClient from './PackingClient';

export const metadata: Metadata = {
  title: 'Ultra packing list',
  description:
    'Build the packing list for your ultramarathon. It reads the aid station gaps, drop bags, night hours and expected weather of your race, starts from a stock list, and an AI chat fits it to you. Download it as a spreadsheet.',
};

function hours(limit: unknown): number {
  const [h, m] = String(limit ?? '').split(':').map(Number);
  return Number.isFinite(h) ? h + (Number.isFinite(m) ? m / 60 : 0) : 0;
}

/** The course files hold the terrain too, so the page reads them here and sends only the facts. */
async function raceFacts(slug: string): Promise<RaceFacts | null> {
  try {
    const file = path.join(process.cwd(), 'public', 'course', 'races', `${slug}.json`);
    const race = JSON.parse(await readFile(file, 'utf8'));
    const toMiles = race.units?.dist === 'km' ? 0.621371 : 1;
    const toFeet = race.units?.elev === 'm' ? 3.28084 : 1;
    const stops = (race.stops ?? []) as Record<string, unknown>[];
    return {
      slug,
      name: String(race.name),
      location: String(race.location ?? ''),
      distance: Math.round(Number(race.distance) * toMiles * 10) / 10,
      climb: Math.round(Number(race.climb ?? 0) * toFeet),
      start: String(race.start ?? '06:00'),
      limitHours: hours(race.limit),
      lat: Number(stops[0]?.lat),
      lon: Number(stops[0]?.lon),
      stops: stops.map((stop) => ({
        name: String(stop.name),
        dist: Math.round(Number(stop.dist) * toMiles * 10) / 10,
        ...(stop.dropBag ? { dropBag: Number(stop.dropBag) } : {}),
        ...(stop.crew ? { crew: String(stop.crew) } : {}),
      })),
    };
  } catch {
    return null;
  }
}

export default async function PackingPage() {
  const races = (await Promise.all(RACES.map((race) => raceFacts(race.slug)))).filter((race) => race !== null);
  return <PackingClient races={races} />;
}
