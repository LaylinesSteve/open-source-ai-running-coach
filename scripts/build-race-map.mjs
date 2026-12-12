#!/usr/bin/env node
// Map data tool for the 3D course pages.
//
// It reads a GPX file and writes the map fields of public/course/races/<slug>.json:
//   track    the course line, from the GPX track points
//   terrain  the elevation grid, from the public Terrarium elevation tiles
//   roads    the roads overlay and road labels, from OpenStreetMap (Overpass API)
// It keeps all other fields in the file.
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
import { inflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const GRID = 160;          // grid points on the long side of the map
const MARGIN = 0.14;       // map margin around the track, as a part of the track size
const MIN_MARGIN_M = 1500;
const MIN_STEP_M = 8;      // drop track points that are nearer than this to the point before
const UA = { 'User-Agent': 'race-map-tool' };

// ---------- GPX ----------

const attr = (s, k) => (new RegExp(k + '="([^"]+)"').exec(s) || [])[1];
const tag = (s, k) => { const m = new RegExp('<' + k + '>([\\s\\S]*?)</' + k + '>').exec(s); return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"').trim() : null; };

function readGpx(file) {
  const xml = readFileSync(file, 'utf8');
  const pts = [...xml.matchAll(/<(trkpt|rtept)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map(m => ({ lat: +attr(m[2], 'lat'), lon: +attr(m[2], 'lon'), alt: tag(m[3], 'ele') == null ? null : +tag(m[3], 'ele') }));
  const wpts = [...xml.matchAll(/<wpt\b([^>]*)>([\s\S]*?)<\/wpt>/g)].map(m => ({ lat: +attr(m[1], 'lat'), lon: +attr(m[1], 'lon'), name: tag(m[2], 'name'), note: tag(m[2], 'cmt') || tag(m[2], 'desc') }));
  if (pts.length < 2) throw new Error('The GPX file has no track.');
  return { pts, wpts };
}

// ---------- elevation tiles ----------

function decodePng(buf) {
  let p = 8, w, h, ct; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || (ct !== 2 && ct !== 6) || d[12]) throw new Error('This PNG format is not supported.'); }
    if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const ch = ct === 2 ? 3 : 4, raw = inflateSync(Buffer.concat(idat)), stride = w * ch, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], i0 = y * (stride + 1) + 1, o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[o + x - ch] : 0, b = y ? out[o - stride + x] : 0, c = x >= ch && y ? out[o - stride + x - ch] : 0;
      let pr = 0;
      if (f === 1) pr = a; else if (f === 2) pr = b; else if (f === 3) pr = (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[o + x] = (raw[i0 + x] + pr) & 255;
    }
  }
  return { w, h, ch, data: out };
}

const mercX = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
const mercY = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };

async function elevationGrid(b, W, H) {
  const cell = (b.lon1 - b.lon0) * 111320 * Math.cos((b.lat0 + b.lat1) / 2 * Math.PI / 180) / (W - 1);
  let z = 8; while (z < 13 && 156543 * Math.cos(b.lat0 * Math.PI / 180) / 2 ** z > cell) z++;
  const tiles = new Map();
  const tile = async (tx, ty) => {
    const k = tx + '/' + ty;
    if (!tiles.has(k)) tiles.set(k, (async () => {
      const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`, { headers: UA });
      if (!res.ok) throw new Error(`Elevation tile ${z}/${k}: HTTP ${res.status}`);
      return decodePng(Buffer.from(await res.arrayBuffer()));
    })());
    return tiles.get(k);
  };
  const px = async (x, y) => { const t = await tile(Math.floor(x / 256), Math.floor(y / 256)), i = ((y & 255) * t.w + (x & 255)) * t.ch; return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768; };
  const grid = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = mercX(b.lon0 + (b.lon1 - b.lon0) * i / (W - 1), z) - .5, y = mercY(b.lat1 - (b.lat1 - b.lat0) * j / (H - 1), z) - .5;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const [p, q, r, s] = await Promise.all([px(x0, y0), px(x0 + 1, y0), px(x0, y0 + 1), px(x0 + 1, y0 + 1)]);
    grid[j * W + i] = p * (1 - fx) * (1 - fy) + q * fx * (1 - fy) + r * (1 - fx) * fy + s * fx * fy;
  }
  return { grid, zoom: z, tiles: tiles.size, cell };
}

function packTerrain(grid, b, W, H) {
  let lo = Infinity, hi = -Infinity; for (const v of grid) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const min = Math.floor(lo), bits = hi - min > 127 ? 16 : 8, step = bits === 16 ? 0.1 : 0.5;
  const buf = Buffer.alloc(W * H * bits / 8);
  grid.forEach((v, i) => { const n = Math.round((v - min) / step); if (bits === 16) buf.writeUInt16LE(Math.min(65535, n), i * 2); else buf[i] = Math.min(255, n); });
  return { w: W, h: H, lon0: b.lon0, lon1: b.lon1, lat0: b.lat0, lat1: b.lat1, bits, min, step, data: buf.toString('base64') };
}

// ---------- roads ----------

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const CLASS = { motorway: 2, trunk: 2, primary: 2, secondary: 1, tertiary: 1, unclassified: 0, residential: 0 };

async function roads(b, KX, KZ) {
  const q = `[out:json][timeout:90];way["highway"~"^(${Object.keys(CLASS).join('|')})$"](${b.lat0},${b.lon0},${b.lat1},${b.lon1});out geom;`;
  // the public Overpass servers are often busy, so try each server two times
  let ways = null, err = '';
  for (const host of [...OVERPASS, ...OVERPASS]) {
    try {
      const res = await fetch(host, { method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(120000) });
      if (res.ok) { ways = (await res.json()).elements || []; break; }
      err = 'HTTP ' + res.status;
    } catch (e) { err = e.message; }
    await new Promise(r => setTimeout(r, 3000));
  }
  if (!ways) throw new Error(`Overpass API: ${err}. Try again later, or use --no-roads.`);
  const scale = Math.max(b.lon1 - b.lon0, b.lat1 - b.lat0) < 0.65 ? 1e5 : 1e4;
  const len = pts => pts.slice(1).reduce((a, p, i) => a + Math.hypot((p.lat - pts[i].lat) * KZ, (p.lon - pts[i].lon) * KX), 0);
  const words = [], named = new Map();
  for (const w of ways) {
    const cls = CLASS[w.tags.highway] ?? 0;
    // cut the way at the map edge, and drop points that are very near the point before
    const pieces = []; let cur = [];
    for (const p of w.geometry || []) {
      if (p.lat < b.lat0 || p.lat > b.lat1 || p.lon < b.lon0 || p.lon > b.lon1) { if (cur.length > 1) pieces.push(cur); cur = []; continue; }
      const l = cur[cur.length - 1]; if (!l || Math.hypot((p.lat - l.lat) * KZ, (p.lon - l.lon) * KX) > 25) cur.push(p);
    }
    if (cur.length > 1) pieces.push(cur);
    for (const pc of pieces) {
      words.push(cls, pc.length); for (const p of pc) words.push(Math.round((p.lat - b.lat0) * scale), Math.round((p.lon - b.lon0) * scale));
      const name = w.tags.name || w.tags.ref; if (!name) continue;
      const n = named.get(name) || { name, cls, total: 0, best: 0 }; const l = len(pc);
      n.total += l; n.cls = Math.max(n.cls, cls); if (l > n.best) { n.best = l; n.at = pc[pc.length >> 1]; } named.set(name, n);
    }
  }
  const lab = n => [n.name, +n.at.lat.toFixed(5), +n.at.lon.toFixed(5)];
  const all = [...named.values()].sort((a, c) => c.total - a.total);
  return {
    packed: Buffer.from(Uint16Array.from(words).buffer).toString('base64'), scale,
    labels: all.filter(n => n.cls > 0).map(lab), localLabels: all.filter(n => n.cls === 0 && n.total > 400).slice(0, 100).map(lab),
    ways: ways.length,
  };
}

// ---------- command line ----------

const toJson = d => JSON.stringify(d, null, 1).replace(/\[\s*(-?[\d.e+-]+|"[^"\n]*")(,\s*(-?[\d.e+-]+|"[^"\n]*"))*\s*\]/g, m => m.replace(/\s*\n\s*/g, '')) + '\n';

async function main() {
  const args = process.argv.slice(2), dry = args.includes('--dry-run'), noRoads = args.includes('--no-roads');
  const wAt = args.indexOf('--water'), water = wAt >= 0 ? Number(args[wAt + 1]) : null;
  const [slug, gpx] = args.filter((a, i) => !a.startsWith('--') && (wAt < 0 || i !== wAt + 1));
  if (!slug || !gpx || !/^[a-z0-9][a-z0-9-]*$/.test(slug) || Number.isNaN(water)) { console.error('Usage: node scripts/build-race-map.mjs <slug> <file.gpx> [--water <metres>] [--no-roads] [--dry-run]'); process.exit(2); }
  const file = resolve(ROOT, 'public/course/races', slug + '.json');
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { slug };

  const { pts, wpts } = readGpx(gpx);
  const lats = pts.map(p => p.lat), lons = pts.map(p => p.lon);
  const la0 = Math.min(...lats), la1 = Math.max(...lats), lo0 = Math.min(...lons), lo1 = Math.max(...lons);
  const KZ = 111132, KX = 111320 * Math.cos((la0 + la1) / 2 * Math.PI / 180);
  const mz = Math.max(MIN_MARGIN_M, (la1 - la0) * KZ * MARGIN) / KZ, mx = Math.max(MIN_MARGIN_M, (lo1 - lo0) * KX * MARGIN) / KX;
  const r4 = v => Math.round(v * 1e4) / 1e4;
  const b = { lat0: r4(la0 - mz), lat1: r4(la1 + mz), lon0: r4(lo0 - mx), lon1: r4(lo1 + mx) };
  const MX = (b.lon1 - b.lon0) * KX, MZ = (b.lat1 - b.lat0) * KZ;
  const W = MX >= MZ ? GRID : Math.max(60, Math.round(GRID * MX / MZ)), H = MX >= MZ ? Math.max(60, Math.round(GRID * MZ / MX)) : GRID;

  console.log(`Map: ${(MX / 1000).toFixed(1)} km by ${(MZ / 1000).toFixed(1)} km, grid ${W} by ${H}`);
  const dem = await elevationGrid(b, W, H);
  console.log(`Terrain: zoom ${dem.zoom}, ${dem.tiles} tiles, one grid point for each ${Math.round(dem.cell)} m`);
  const lowTrack = Math.min(...pts.map(p => p.alt ?? Infinity)), lowGrid = dem.grid.reduce((a, v) => Math.min(a, v), Infinity);
  if (water != null) dem.grid.forEach((v, i) => { if (v < water) dem.grid[i] = water; });
  else if (lowTrack - lowGrid > 60) console.log(`! The terrain goes down to ${Math.round(lowGrid)} m, but the lowest track point is at ${Math.round(lowTrack)} m. If the course is next to a lake or the sea, run again with --water <surface level in metres>.`);
  const terrain = packTerrain(dem.grid, b, W, H); if (water != null) terrain.water = water;
  const demAt = (lat, lon) => { const gx = Math.max(0, Math.min(W - 1.001, (lon - b.lon0) / (b.lon1 - b.lon0) * (W - 1))), gy = Math.max(0, Math.min(H - 1.001, (b.lat1 - lat) / (b.lat1 - b.lat0) * (H - 1))), i = gx | 0, j = gy | 0, fx = gx - i, fy = gy - j, g = dem.grid; return g[j * W + i] * (1 - fx) * (1 - fy) + g[j * W + i + 1] * fx * (1 - fy) + g[(j + 1) * W + i] * (1 - fx) * fy + g[(j + 1) * W + i + 1] * fx * fy; };

  // track: the GPX altitude when the file has it, else the terrain
  const track = []; let last = null, dist = 0, up = 0;
  pts.forEach((p, k) => {
    const d = last ? Math.hypot((p.lat - last.lat) * KZ, (p.lon - last.lon) * KX) : Infinity;
    if (d < MIN_STEP_M && k < pts.length - 1) return;
    const alt = p.alt != null ? p.alt : demAt(p.lat, p.lon);
    if (last) { dist += d; up += Math.max(0, alt - last.alt); }
    last = { lat: p.lat, lon: p.lon, alt }; track.push([+p.lat.toFixed(5), +p.lon.toFixed(5), +alt.toFixed(1)]);
  });
  console.log(`Track: ${track.length} points (GPX has ${pts.length}), ${(dist / 1000).toFixed(2)} km = ${(dist / 1609.344).toFixed(2)} mi, climb ${Math.round(up)} m = ${Math.round(up * 3.28084)} ft`);

  let rd = null;
  if (!noRoads) {
    try { rd = await roads(b, KX, KZ); console.log(`Roads: ${rd.ways} ways, ${rd.labels.length} main labels, ${rd.localLabels.length} local labels`); delete rd.ways; }
    // the roads are optional, so a busy roads server does not stop the tool
    catch (e) { console.log(`! ${e.message}\n! ${old.roads ? 'The tool kept the roads that the file already has.' : 'The file has no roads. Run the tool again later to add them.'}`); }
  }

  if (wpts.length) {
    console.log('\nWaypoints in the GPX file:');
    // where on the track each waypoint is: every pass within 150 m
    const cum = [0]; for (let i = 1; i < track.length; i++) cum.push(cum[i - 1] + Math.hypot((track[i][0] - track[i - 1][0]) * KZ, (track[i][1] - track[i - 1][1]) * KX));
    console.table(wpts.map(w => {
      const d = track.map(t => Math.hypot((t[0] - w.lat) * KZ, (t[1] - w.lon) * KX)), passes = [];
      for (let i = 0; i < d.length; i++) if (d[i] < 150 && d[i] <= (d[i - 1] ?? 1e9) && d[i] < (d[i + 1] ?? 1e9) && (!passes.length || cum[i] - passes[passes.length - 1] > 800)) passes.push(cum[i]);
      return { name: w.name, lat: +w.lat.toFixed(5), lon: +w.lon.toFixed(5), 'track mi': passes.map(m => (m / 1609.344).toFixed(1)).join(', '), note: (w.note || '').slice(0, 70) };
    }));
  }

  const data = { ...old, terrain, track }; if (rd) data.roads = rd; else if (noRoads) delete data.roads;
  if (dry) console.log('\nDry run. No file was written.');
  else { writeFileSync(file, toJson(data)); console.log(`\nWrote ${file} (${Math.round(toJson(data).length / 1024)} KB)`); }
  const missing = ['name', 'distance', 'stops'].filter(k => !data[k]);
  if (missing.length) console.log(`The page also needs: ${missing.join(', ')}. Run scripts/import-race.mjs or add them by hand.`);
}

main().catch(e => { console.error('Error: ' + e.message); process.exit(1); });
