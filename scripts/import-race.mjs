#!/usr/bin/env node
// Race importer for the 3D course pages.
//
// It reads one or more sources (a web page, a PDF, a spreadsheet, a document or
// a text file), asks the AI for the race basics and the aid station list, and
// writes them to public/course/races/<slug>.json. The work is in lib/course/sources.mjs.
//
// It changes only the fields that it owns: name, location, units, distance,
// climb, start, limit, stops and sources. It keeps all other fields in the file
// (track, terrain, roads, sections and so on).
//
//   node scripts/import-race.mjs <slug> <source> [<source> ...] [--race "50 mile"] [--dry-run]
//
// A source is a URL or a file path. --dry-run prints the result and writes nothing.
// The script uses GEMINI_API_KEY and GEMINI_MODEL, the same as the app.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadUrl, sourcePart, sourceType, extractRequest, extractAnswer, normalise, check, merge, toJson } from '../lib/course/sources.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['.env.local', '.env']) { try { process.loadEnvFile(resolve(ROOT, f)); } catch { /* the file is optional */ } }

const isUrl = s => /^https?:\/\//i.test(s);
const loadSource = src => isUrl(src) ? loadUrl(src) : sourcePart(basename(src), readFileSync(src), sourceType(src));

async function extract(parts, hint) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set. Add it to .env or to the environment.');
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(extractRequest(parts, hint)),
  });
  if (!res.ok) throw new Error(`Gemini API error ${res.status}: ${(await res.text()).slice(0, 500)}`);
  return normalise(extractAnswer(await res.json()));
}

async function main() {
  const args = process.argv.slice(2), dry = args.includes('--dry-run');
  const hintAt = args.indexOf('--race'), hint = hintAt >= 0 ? args[hintAt + 1] : null;
  const rest = args.filter((a, i) => !a.startsWith('--') && (hintAt < 0 || i !== hintAt + 1));
  const [slug, ...sources] = rest;
  if (!slug || !sources.length || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    console.error('Usage: node scripts/import-race.mjs <slug> <url or file> [<url or file> ...] [--race "50 mile"] [--dry-run]\nThe slug uses lower-case letters, digits and "-".');
    process.exit(2);
  }
  const file = resolve(ROOT, 'public/course/races', slug + '.json');
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};

  console.log(`Reading ${sources.length} source${sources.length > 1 ? 's' : ''}…`);
  const parts = (await Promise.all(sources.map(loadSource))).flat();
  console.log('Asking the AI…');
  const r = await extract(parts, hint || old.name || slug);
  const warnings = check(r);
  const { data, keptStopFields } = merge(old, r, slug, sources.filter(isUrl));

  console.log(`\n${data.name}${data.location ? ' · ' + data.location : ''}`);
  console.log(`${data.distance} ${data.units.dist}${data.climb != null ? ` · +${data.climb} ${data.units.elev}` : ''}${data.start ? ` · start ${data.start}` : ''}${data.limit ? ` · limit ${data.limit}` : ''}\n`);
  console.table(data.stops.map(s => ({ id: s.id, name: s.name, dist: s.dist, cutoff: s.cutoff || '', services: s.services || '', crew: s.crew || '', bag: s.dropBag || '', turn: s.turnaround ? 'yes' : '' })));
  if (old.stops && !keptStopFields) console.log('! The stop list changed. The importer did not keep the old stop positions, climbs and notes.');
  if (warnings.length) { console.log('\nCheck these items:'); warnings.forEach(w => console.log('  - ' + w)); }
  const missing = ['track', 'terrain'].filter(k => !data[k]);
  if (missing.length) console.log(`\nThe page also needs: ${missing.join(', ')}. See public/course/README.md.`);

  if (dry) console.log('\nDry run. No file was written.');
  else { writeFileSync(file, toJson(data)); console.log(`\nWrote ${file}`); }
}

main().catch(e => { console.error('Error: ' + e.message); process.exit(1); });
