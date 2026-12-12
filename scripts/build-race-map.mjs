#!/usr/bin/env node
// Map data tool for the 3D course pages.
//
// It reads a GPX file and writes the map fields of public/course/races/<slug>.json:
// track, terrain and roads. It keeps all other fields in the file.
// The work is in lib/course/map.mjs.
//
//   node scripts/build-race-map.mjs <slug> <file.gpx> [--water <metres>] [--no-roads] [--dry-run]
//
// --water is the surface level of a lake or the sea next to the course. The elevation
// tiles have the lake bed, not the surface. The tool lifts the bed to this level and
// the page shows it as water.
//
// It also prints the waypoints of the GPX file, because a race GPX often has the aid stations.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMap } from '../lib/course/map.mjs';
import { toJson } from '../lib/course/sources.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const args = process.argv.slice(2), dry = args.includes('--dry-run'), noRoads = args.includes('--no-roads');
  const wAt = args.indexOf('--water'), water = wAt >= 0 ? Number(args[wAt + 1]) : null;
  const [slug, gpx] = args.filter((a, i) => !a.startsWith('--') && (wAt < 0 || i !== wAt + 1));
  if (!slug || !gpx || !/^[a-z0-9][a-z0-9-]*$/.test(slug) || Number.isNaN(water)) { console.error('Usage: node scripts/build-race-map.mjs <slug> <file.gpx> [--water <metres>] [--no-roads] [--dry-run]'); process.exit(2); }
  const file = resolve(ROOT, 'public/course/races', slug + '.json');
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { slug };

  const map = await buildMap(readFileSync(gpx, 'utf8'), { water, roads: !noRoads, log: line => console.log(line) });
  map.warnings.forEach(w => console.log('! ' + w.replace('set the water level (the surface level in metres)', 'run again with --water <surface level in metres>')));
  if (map.roadsError) console.log(`! ${map.roadsError}\n! ${old.roads ? 'The tool kept the roads that the file already has.' : 'The file has no roads. Run the tool again later to add them.'}`);
  if (map.waypoints.length) {
    console.log('\nWaypoints in the GPX file:');
    console.table(map.waypoints.map(w => ({ name: w.name, lat: w.lat, lon: w.lon, 'track mi': w.passesM.map(m => (m / 1609.344).toFixed(1)).join(', '), note: (w.note || '').slice(0, 70) })));
  }

  const data = { ...old, terrain: map.terrain, track: map.track }; if (map.roads) data.roads = map.roads; else if (noRoads) delete data.roads;
  if (dry) console.log('\nDry run. No file was written.');
  else { writeFileSync(file, toJson(data)); console.log(`\nWrote ${file} (${Math.round(toJson(data).length / 1024)} KB)`); }
  const missing = ['name', 'distance', 'stops'].filter(k => !data[k]);
  if (missing.length) console.log(`The page also needs: ${missing.join(', ')}. Run scripts/import-race.mjs or add them by hand.`);
}

main().catch(e => { console.error('Error: ' + e.message); process.exit(1); });
