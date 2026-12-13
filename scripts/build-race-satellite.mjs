// Makes the aerial image for the "Satellite" option of a race course page.
//
//   node scripts/build-race-satellite.mjs <slug> [<slug> ...]
//
// The script reads the map area from public/course/races/<slug>.json. It gets the
// image tiles for that area from the USGS National Map (USGSImageryOnly, public
// domain). It writes public/course/races/sat/<slug>.jpg and sets "satellite" in
// the race file.
//
// The tiles use the Web Mercator projection, and the course engine puts the image
// on the terrain with latitude in equal steps. For a map area of this size the
// difference is less than 2 pixels, so the script does not correct it.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import sharp from 'sharp';

const TILES = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile';
const LONG_SIDE = 2048; // pixels on the long side of the image
const MAX_ZOOM = 16;
const DIR = new URL('../public/course/races/', import.meta.url);

// position in the world image, in pixels, at zoom z
const px = (lon, z) => ((lon + 180) / 360) * 256 * 2 ** z;
const py = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z;
};

async function tile(z, x, y) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${TILES}/${z}/${y}/${x}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt == 4) throw new Error(`tile ${z}/${y}/${x}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

async function build(slug) {
  const file = new URL(`${slug}.json`, DIR);
  const race = JSON.parse(await readFile(file, 'utf8'));
  const { lon0, lon1, lat0, lat1 } = race.terrain;

  // size of the image: the same shape as the ground
  const gw = (lon1 - lon0) * Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180), gh = lat1 - lat0;
  const k = LONG_SIDE / Math.max(gw, gh), w = Math.round(gw * k), h = Math.round(gh * k);

  // the lowest zoom that has a pixel or more for each pixel of the image
  let z = 8;
  while (z < MAX_ZOOM && (px(lon1, z) - px(lon0, z) < w || py(lat0, z) - py(lat1, z) < h)) z++;

  const x0 = Math.floor(px(lon0, z) / 256), x1 = Math.floor(px(lon1, z) / 256);
  const y0 = Math.floor(py(lat1, z) / 256), y1 = Math.floor(py(lat0, z) / 256);
  const jobs = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push({ x, y });
  const parts = [];
  for (let i = 0; i < jobs.length; i += 8) {
    parts.push(...(await Promise.all(jobs.slice(i, i + 8).map(async (j) => ({ input: await tile(z, j.x, j.y), left: (j.x - x0) * 256, top: (j.y - y0) * 256 })))));
  }
  const mosaic = await sharp({ create: { width: (x1 - x0 + 1) * 256, height: (y1 - y0 + 1) * 256, channels: 3, background: '#000' } })
    .composite(parts).png({ compressionLevel: 1 }).toBuffer();

  // cut the map area from the tiles, and make it the size of the image
  const left = Math.round(px(lon0, z) - x0 * 256), top = Math.round(py(lat1, z) - y0 * 256);
  const cw = Math.round(px(lon1, z) - px(lon0, z)), ch = Math.round(py(lat0, z) - py(lat1, z));
  const cut = sharp(mosaic)
    .extract({ left, top, width: cw, height: ch }).resize(w, h, { fit: 'fill' });
  await mkdir(new URL('sat/', DIR), { recursive: true });
  // the tiles are black where USGS has no image, for example far from the shore of a large lake. Make those pixels water blue.
  const { data, info } = await cut.raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += info.channels) if (data[i] < 5 && data[i + 1] < 5 && data[i + 2] < 5) { data[i] = 30; data[i + 1] = 58; data[i + 2] = 82; }
  const jpg = await sharp(data, { raw: info }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
  await writeFile(new URL(`sat/${slug}.jpg`, DIR), jpg);

  if (race.satellite != `sat/${slug}.jpg`) {
    // add the field after "terrain" in the text, so the layout of the file stays the same
    const text = await readFile(file, 'utf8');
    race.satellite = `sat/${slug}.jpg`;
    await writeFile(file, text.includes('"satellite"') ? JSON.stringify(race) : text.replace(/^\{\s*/, (m) => `${m}"satellite": "sat/${slug}.jpg", `));
  }
  console.log(`${slug}: zoom ${z}, ${jobs.length} tiles, ${w}x${h}, ${Math.round(jpg.length / 1024)} KB`);
}

const slugs = process.argv.slice(2);
if (!slugs.length) { console.error('Usage: node scripts/build-race-satellite.mjs <slug> [<slug> ...]'); process.exit(1); }
for (const slug of slugs) await build(slug);
