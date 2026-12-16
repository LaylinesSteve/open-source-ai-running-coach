// Shared engine for the 3D course pages.
// The engine has no race content. It reads one race data file
// (/course/races/<race>.json) and builds the page from it.
// The data format is in /course/README.md.
(function () {
'use strict';

const $ = id => document.getElementById(id);
const FT = 3.28084;
// Race data can come from an import of a web page or a document, so the engine
// treats every string as text. It escapes the text before it goes into HTML.
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeColor = (c, d) => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : d;
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '#';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const nearest = (list, v) => list.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a);
const num = n => Number(n).toLocaleString();

// ---------- load ----------
function raceSlug() {
  const q = new URLSearchParams(location.search).get('race');
  const last = location.pathname.split('/').filter(Boolean).pop() || '';
  const slug = (q || last).toLowerCase();
  return /^[a-z0-9][a-z0-9-]*$/.test(slug) ? slug : null;
}
function fail(msg) { const l = $('load'); if (l) l.textContent = msg; }

const slug = raceSlug();
if (!slug) fail('No race was given in the address.');
// a race that a visitor made has an id that starts with "u-". Its data is in the database.
else fetch(slug.startsWith('u-') ? '/api/course/' + slug : '/course/races/' + slug + '.json')
  .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
  .then(render)
  .catch(e => { console.error(e); fail('The course "' + slug + '" did not load.'); });

// ---------- render ----------
function render(D) {
  const DU = D.units && D.units.dist === 'km' ? 'km' : 'mi';
  const EU = D.units && D.units.elev === 'm' ? 'm' : 'ft';
  const DWORD = DU === 'mi' ? 'mile' : 'km';
  const elevOut = m => EU === 'ft' ? m * FT : m;
  const ACCENT = safeColor(D.accent, '#f3c623');
  document.documentElement.style.setProperty('--blaze', ACCENT);

  // "14:01" -> "2:01 PM". Hours of 24 or more show the day offset, for races longer than one day.
  const clock = (t, short) => {
    const m = /^(\d{1,3}):(\d{2})$/.exec(t || ''); if (!m) return esc(t);
    const v = +m[1] * 60 + +m[2], day = Math.floor(v / 1440), h = Math.floor(v % 1440 / 60), mm = v % 60;
    return (((h + 11) % 12) + 1) + (short && !mm ? '' : ':' + String(mm).padStart(2, '0')) + ' ' + (h >= 12 ? 'PM' : 'AM') + (day ? ' +' + day + 'd' : '');
  };

  // ---------- page text ----------
  document.title = D.name + ' course in 3D | Open Running Coach';
  if (D.description) $('desc').setAttribute('content', D.description);
  $('title').innerHTML = esc(D.name) + ' <b>in 3D</b>';
  $('sub').textContent = [
    D.distance + ' ' + DU,
    D.climb != null && '+' + num(D.climb) + ' ' + EU,
    D.start && D.limit ? clock(D.start, 1) + '–' + clock(D.limit, 1) + ' limit' : D.start && clock(D.start, 1) + ' start',
    D.location
  ].filter(Boolean).join(' · ');
  if (D.loadingText) $('load').textContent = D.loadingText;

  const KINDS = (D.kinds && D.kinds.length ? D.kinds : [{ key: 'course', label: 'Course', color: ACCENT }])
    .map(k => ({ key: k.key, label: k.label, color: safeColor(k.color, '#d8dccf') }));
  const kindColor = key => (KINDS.find(k => k.key === key) || KINDS[0]).color;
  $('legend').innerHTML = KINDS.map(k => `<span><i style="background:${k.color}"></i>${esc(k.label)}</span>`).join('');

  // ---------- options menu ----------
  // The 3D block shows the button and adds the items that this race has.
  {
    const btn = $('optBtn'), menu = $('optMenu');
    const open = on => { menu.hidden = !on; btn.setAttribute('aria-expanded', on); };
    btn.onclick = () => open(menu.hidden);
    addEventListener('click', e => { if (!menu.hidden && !e.target.closest('.menu')) open(false); });
    addEventListener('keydown', e => { if (e.key == 'Escape' && !menu.hidden) { open(false); btn.focus(); } });
    $('optLook').onclick = e => { e.preventDefault(); open(false); $('lookSec').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  }

  // ---------- terrain grid ----------
  const T = D.terrain, W = T.w, H = T.h, LON0 = T.lon0, LON1 = T.lon1, LAT0 = T.lat0, LAT1 = T.lat1;
  // metres for each degree, at the latitude of the map
  const KZ = 111132, KX = 111320 * Math.cos((LAT0 + LAT1) / 2 * Math.PI / 180);
  const MX = (LON1 - LON0) * KX, MZ = (LAT1 - LAT0) * KZ;
  // scene units for each metre. Every map is about 1,500 units across, so camera distances stay the same.
  const S = 1500 / Math.max(MX, MZ);
  const dem = new Float32Array(W * H);
  {
    const raw = atob(T.data), step = T.step || 1, min = T.min || 0;
    if (T.bits === 16) for (let i = 0; i < W * H; i++) dem[i] = min + (raw.charCodeAt(i * 2) | raw.charCodeAt(i * 2 + 1) << 8) * step;
    else for (let i = 0; i < W * H; i++) dem[i] = min + raw.charCodeAt(i) * step;
  }
  for (let pass = 0; pass < 2; pass++) {
    const c = dem.slice();
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      let t = 0, n = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < W && y < H) { t += c[y * W + x]; n++; } }
      dem[j * W + i] = t / n;
    }
  }
  let demMin = Infinity, demMax = -Infinity;
  for (let i = 0; i < W * H; i++) { if (dem[i] < demMin) demMin = dem[i]; if (dem[i] > demMax) demMax = dem[i]; }
  const [CLO, CHI] = T.colorRange || [demMin, demMax];
  const RELIEF = Math.max(1, CHI - CLO);
  const BASE = CLO - RELIEF * 0.1;
  function demAt(lat, lon) {
    const gx = clamp((lon - LON0) / (LON1 - LON0) * (W - 1), 0, W - 1.001), gy = clamp((LAT1 - lat) / (LAT1 - LAT0) * (H - 1), 0, H - 1.001);
    const i = gx | 0, j = gy | 0, fx = gx - i, fy = gy - j, a = dem[j * W + i], b = dem[j * W + i + 1], c = dem[(j + 1) * W + i], d = dem[(j + 1) * W + i + 1];
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
  }

  // ---------- track ----------
  const P = D.track.map(p => ({ lat: p[0], lon: p[1], alt: p[2] }));
  const xOf = lon => (lon - LON0) * KX * S - MX * S / 2, zOf = lat => MZ * S / 2 - (lat - LAT0) * KZ * S;
  const dm = (a, b) => Math.hypot((b.lat - a.lat) * KZ, (b.lon - a.lon) * KX);
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + dm(P[i - 1], P[i]));
  const TOT = cum[cum.length - 1];
  let dist = 0, follow = false;

  // ---------- stops ----------
  // Each stop snaps to the nearest track point that is near its share of the distance.
  // A stop the course visits two times is two stops, so the share keeps the visits apart.
  const STOPS = D.stops.map((s, k) => Object.assign({}, s, { id: s.id || 'AS' + k }));
  const LAST = STOPS.length - 1, DIST = D.distance || STOPS[LAST].dist;
  STOPS.forEach(s => {
    const pct = s.pct != null ? s.pct : s.dist / DIST;
    let best = 1e9, bi = -1;
    for (let i = 0; i < P.length; i++) { if (Math.abs(cum[i] / TOT - pct) > .04) continue; const d = dm(P[i], s); if (d < best) { best = d; bi = i; } }
    // When the course goes by the place two times in the window, take the time that is nearest to the stop's distance.
    if (bi >= 0 && s.lat != null) { let off = 1e9; for (let i = 0; i < P.length; i++) { const o = Math.abs(cum[i] / TOT - pct); if (o <= .04 && o < off && dm(P[i], s) < best + 75) { off = o; bi = i; } } }
    if (bi < 0 || s.lat == null) bi = idxAt(pct * TOT);
    s.i = bi; s.d = cum[bi];
  });
  STOPS[0].i = 0; STOPS[0].d = 0; STOPS[LAST].i = P.length - 1; STOPS[LAST].d = TOT;
  // climb and descent for each leg: use the data when it has them, else measure the track
  // legClimb: false in the data hides the climb of each leg, for a track with poor altitude
  const CLIMB = D.legClimb !== false;
  STOPS.forEach((s, k) => {
    if (!k || !CLIMB || (s.gain != null && s.loss != null)) return;
    // count a change only after it is more than 3 m, so small errors in the GPS altitude do not add up
    let up = 0, down = 0, ref = P[STOPS[k - 1].i].alt;
    for (let i = STOPS[k - 1].i + 1; i <= s.i; i++) { const d = P[i].alt - ref; if (d > 3) { up += d; ref = P[i].alt; } else if (d < -3) { down -= d; ref = P[i].alt; } }
    if (s.gain == null) s.gain = Math.round(elevOut(up));
    if (s.loss == null) s.loss = Math.round(elevOut(down));
  });
  const stopName = k => k == 0 ? 'Start' : k == LAST ? 'Finish' : STOPS[k].id;

  function near(a, b, pt) { let best = 1e9, bi = a; for (let i = a; i <= b; i++) { const d = dm(P[i], pt); if (d < best) { best = d; bi = i; } } return bi; }
  function idxAt(d) { let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; } return lo; }
  // track distance (m) -> official distance, in the race units
  function distOf(d) { for (let k = 1; k < STOPS.length; k++) { const A = STOPS[k - 1], B = STOPS[k]; if (d <= B.d) return A.dist + (B.dist - A.dist) * ((d - A.d) / Math.max(1, B.d - A.d)); } return DIST; }

  // ---------- landmarks and sections ----------
  // A landmark is a named place on the course. Each pass is one time the course goes by it.
  const LMS = (D.landmarks || []).map(L => Object.assign({}, L, {
    passes: (L.passes || []).map(p => Object.assign({}, p, { i: near(STOPS[p.between[0]].i, STOPS[p.between[1]].i, L) }))
  }));
  const LAND = []; LMS.forEach(L => L.passes.forEach(p => { if (p.note) LAND.push([distOf(cum[p.i]), L.name, p.note]); }));
  LAND.sort((a, b) => a[0] - b[0]);
  const anchor = t => t.stop != null ? STOPS[t.stop].i : LMS[t.landmark].passes[t.pass || 0].i;
  const SEC = []; {
    let a = 0;
    (D.sections && D.sections.length ? D.sections : [{ kind: KINDS[0].key, name: 'Course' }]).forEach(s => {
      const b = s.to ? anchor(s.to) : P.length - 1;
      SEC.push({ name: s.name, a, b, col: kindColor(s.kind) }); a = b;
    });
  }

  // ---------- 3D scene ----------
  const stage = $('stage'), cv = $('gl');
  if (!window.THREE) { fail('3D needs WebGL and the three.js library, which did not load.'); }
  else {
    const R = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
    R.setPixelRatio(Math.min(2, devicePixelRatio));
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#10231a');
    scene.fog = new THREE.Fog('#10231a', 3200, 6000);
    const cam = new THREE.PerspectiveCamera(42, 1, 5, 8000);
    const ctl = new THREE.OrbitControls(cam, cv); ctl.enableDamping = true; ctl.maxPolarAngle = 1.45; ctl.minDistance = 60; ctl.maxDistance = 4500;
    scene.add(new THREE.HemisphereLight('#f4f0dc', '#203024', .55));
    const sun = new THREE.DirectionalLight('#fff4d8', 1.05); sun.position.set(-900, 1100, -600); scene.add(sun);
    // vertical exaggeration. Flat courses get more, mountain courses get less.
    const EX = T.exaggeration || clamp(0.037 * Math.max(MX, MZ) / RELIEF, 1, 8);

    // terrain texture: colour by height, hill shade, and contour lines
    const TS = 8, tc = document.createElement('canvas'); tc.width = (W - 1) * TS; tc.height = (H - 1) * TS;
    {
      const g = tc.getContext('2d'), img = g.createImageData(tc.width, tc.height), px = img.data;
      const stops = [[0, [40, 70, 58]], [.232, [52, 90, 62]], [.415, [78, 110, 70]], [.598, [118, 132, 88]], [.78, [160, 156, 118]], [1, [205, 196, 164]]];
      const WATER = T.water != null ? T.water + RELIEF * .004 : -Infinity; // a lake or the sea shows as flat blue
      const ramp = h => { if (h <= WATER) return [44, 84, 104]; const t = (h - CLO) / RELIEF; for (let k = 1; k < stops.length; k++) if (t <= stops[k][0]) { const [a, ca] = stops[k - 1], [b, cb] = stops[k], f = Math.max(0, (t - a) / (b - a)); return ca.map((v, j) => v + (cb[j] - v) * f); } return stops[stops.length - 1][1]; };
      const CI = nearest([1, 2, 5, 10, 20, 50, 100, 200], RELIEF / 16); // contour interval, in metres
      const hAt = (x, y) => { const gx = x / TS, gy = y / TS, i = Math.min(W - 2, gx | 0), j = Math.min(H - 2, gy | 0), fx = gx - i, fy = gy - j; return dem[j * W + i] * (1 - fx) * (1 - fy) + dem[j * W + i + 1] * fx * (1 - fy) + dem[(j + 1) * W + i] * (1 - fx) * fy + dem[(j + 1) * W + i + 1] * fx * fy; };
      const hs = new Float32Array(tc.width * tc.height); for (let y = 0; y < tc.height; y++) for (let x = 0; x < tc.width; x++) hs[y * tc.width + x] = hAt(x, y);
      // the shade strength follows the relief, so a mountain map does not go black and white
      const SH = 0.8 * 82 / RELIEF;
      for (let y = 0; y < tc.height; y++) for (let x = 0; x < tc.width; x++) {
        const k = y * tc.width + x, h = hs[k]; let c = ramp(h);
        const xl = hs[k - (x > 0 ? 1 : 0)], xr = hs[k + (x < tc.width - 1 ? 1 : 0)], yu = hs[k - (y > 0 ? tc.width : 0)], yd = hs[k + (y < tc.height - 1 ? tc.width : 0)];
        const sh = clamp(1 + ((xl - xr) + (yu - yd)) * SH, .6, 1.3); c = c.map(v => v * sh);
        const b5 = Math.floor(h / CI); let line = 0;
        if (x < tc.width - 1 && Math.floor(xr / CI) != b5 || y < tc.height - 1 && Math.floor(yd / CI) != b5) line = (Math.floor(Math.max(h, xr, yd) / CI) % 5 == 0) ? .3 : .12;
        c = c.map(v => v * (1 - line)); px[k * 4] = c[0]; px[k * 4 + 1] = c[1]; px[k * 4 + 2] = c[2]; px[k * 4 + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    }
    const tex = new THREE.CanvasTexture(tc); tex.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(MX * S, MZ * S, W - 1, H - 1); geo.rotateX(-Math.PI / 2);
    const terr = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex })); scene.add(terr);
    const base = new THREE.Mesh(new THREE.BoxGeometry(MX * S, 4, MZ * S), new THREE.MeshLambertMaterial({ color: '#0a1510' })); scene.add(base);
    const yOf = h => (h - BASE) * S * EX;
    { const p = geo.attributes.position; for (let i = 0; i < W * H; i++) p.setY(i, yOf(dem[i])); p.needsUpdate = true; geo.computeVertexNormals(); base.position.y = -2; }

    // Two optional map layers, each with a switch in the Options menu:
    // - roads: OpenStreetMap roads, drawn on a copy of the ground image.
    //   packed as uint16: class (0 local, 1 county, 2 highway), point count, then lat/lon offsets from the map corner.
    // - satellite: one aerial image of the map area. The page gets the image when the visitor turns the switch on.
    const RL = []; let roadsOn = false, satOn = false, satImg = null; const texOf = {};
    const hasRoads = D.roads && D.roads.packed, hasSat = !!D.satellite;
    const layerTex = () => {
      const base = satOn && satImg ? satImg : tc; if (!roadsOn) { if (base == tc) return tex; }
      const c = document.createElement('canvas'); c.width = base.width; c.height = base.height; const g = c.getContext('2d'); g.drawImage(base, 0, 0);
      if (roadsOn) {
        const raw = atob(D.roads.packed), sc = D.roads.scale || 1e5, rb = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) rb[i] = raw.charCodeAt(i);
        const ru = new Uint16Array(rb.buffer), ways = [[], [], []], k = c.width / tc.width; // k keeps the road width the same on a larger image
        for (let i = 0; i < ru.length;) { const cls = ru[i++], n = ru[i++], w = []; for (let q = 0; q < n; q++, i += 2) w.push([ru[i + 1] / sc / (LON1 - LON0) * c.width, (1 - ru[i] / sc / (LAT1 - LAT0)) * c.height]); (ways[cls] || ways[0]).push(w); }
        const draw = (cls, width, col) => { g.lineWidth = width * k; g.strokeStyle = col; g.beginPath(); ways[cls].forEach(w => w.forEach((q, j) => j ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke(); };
        g.lineJoin = g.lineCap = 'round';
        draw(0, 1.6, '#ffffff8c'); draw(1, 5, '#0b150f99'); draw(2, 7, '#0b150fb3'); draw(1, 2.6, '#ffffffd9'); draw(2, 4, '#ffffff');
      }
      const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
    };
    // each mix of the two layers is made one time, then kept
    const showLayers = () => { const key = (satOn && satImg ? 's' : '') + (roadsOn ? 'r' : ''); terr.material.map = texOf[key] || (texOf[key] = layerTex()); terr.material.needsUpdate = true; };
    if (hasRoads) {
      (D.roads.labels || []).forEach(L => RL.push({ name: L[0], lat: L[1], lon: L[2] }));
      // local road labels, longest road first: the longest always show, the others show as the camera gets near
      (D.roads.localLabels || []).forEach((L, k) => RL.push({ name: L[0], lat: L[1], lon: L[2], within: k < 14 ? 1e9 : k < 45 ? 1300 : 750, local: 1 }));
      $('rd').hidden = false; $('optBtn').hidden = false;
      $('rd').onclick = () => { roadsOn = !roadsOn; $('rd').setAttribute('aria-checked', roadsOn); showLayers(); };
    }
    const SAT_KEY = 'course-satellite';
    if (hasSat) {
      $('sat').hidden = false; $('optBtn').hidden = false;
      $('sat').onclick = () => {
        satOn = !satOn; $('sat').setAttribute('aria-checked', satOn);
        try { localStorage.setItem(SAT_KEY, satOn ? '1' : '0'); } catch (err) { /* private mode */ }
        if (satOn && !satImg) {
          const im = new Image(); $('sat').disabled = true;
          im.onload = () => { satImg = im; $('sat').disabled = false; showLayers(); };
          im.onerror = () => { satOn = false; $('sat').disabled = false; $('sat').setAttribute('aria-checked', false); };
          im.src = '/course/races/' + D.satellite;
        } else showLayers();
      };
      // the satellite view is on at the start, unless the visitor turned it off on an earlier visit
      let satPref = '1'; try { satPref = localStorage.getItem(SAT_KEY) || '1'; } catch (err) { /* private mode */ }
      if (satPref != '0') $('sat').onclick();
    }

    // course line: one flat ribbon for each section. The ribbon lies on the terrain.
    const lift = 1.5, HALF = 4.5, HALF_NEAR = 1.8; // half of the line width, for a far camera and a near camera
    // height of the terrain mesh at a scene position. It uses the same triangles as the mesh, so the ribbon does not go below the surface.
    const groundY = (x, z) => {
      const gx = clamp((x + MX * S / 2) / (MX * S) * (W - 1), 0, W - 1), gy = clamp((z + MZ * S / 2) / (MZ * S) * (H - 1), 0, H - 1);
      const i = Math.min(W - 2, gx | 0), j = Math.min(H - 2, gy | 0), fx = gx - i, fy = gy - j;
      const ha = dem[j * W + i], hb = dem[(j + 1) * W + i], hc = dem[(j + 1) * W + i + 1], hd = dem[j * W + i + 1];
      return yOf(fx + fy <= 1 ? ha + (hd - ha) * fx + (hb - ha) * fy : hc + (hb - hc) * (1 - fx) + (hd - hc) * (1 - fy));
    };
    const posAt = i => { const x = xOf(P[i].lon), z = zOf(P[i].lat); return new THREE.Vector3(x, groundY(x, z) + lift, z); };
    // each ribbon keeps its centre line and its side direction, so the width can change with the camera distance
    const ribbons = []; let lineHalf = 0;
    SEC.forEach((s, k) => {
      const n = s.b - s.a + 1; if (n < 2) return;
      const mid = new Float32Array(n * 4), idx = [];
      for (let i = s.a, q = 0; i <= s.b; i++, q++) {
        const c = posAt(i), A = posAt(Math.max(s.a, i - 1)), B = posAt(Math.min(s.b, i + 1));
        // the side direction is level and square to the course
        let dx = B.x - A.x, dz = B.z - A.z; const len = Math.hypot(dx, dz) || 1;
        mid.set([c.x, c.z, -dz / len, dx / len], q * 4);
        if (q) { const v = q * 2; idx.push(v - 2, v, v - 1, v - 1, v, v + 1); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); g.setIndex(idx);
      // the offset keeps the ribbon in front of the terrain. A later section goes on top where two sections share ground.
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: s.col, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 - k, polygonOffsetUnits: -4 - k }));
      m.renderOrder = 1 + k; m.frustumCulled = false; scene.add(m); ribbons.push({ mid, pos: g.attributes.position });
    });
    function setLineWidth(half) {
      lineHalf = half;
      ribbons.forEach(({ mid, pos }) => {
        const a = pos.array;
        for (let q = 0, o = 0; q < mid.length; q += 4, o += 6) {
          const lx = mid[q] + mid[q + 2] * half, lz = mid[q + 1] + mid[q + 3] * half, rx = mid[q] - mid[q + 2] * half, rz = mid[q + 1] - mid[q + 3] * half;
          a[o] = lx; a[o + 1] = groundY(lx, lz) + lift; a[o + 2] = lz; a[o + 3] = rx; a[o + 4] = groundY(rx, rz) + lift; a[o + 5] = rz;
        }
        pos.needsUpdate = true;
      });
    }
    setLineWidth(HALF);

    // ---------- runner ----------
    // The visitor can pick a character and design the runner. The design is saved in the browser, for all races.
    const SWATCH = ['#f3c623', '#ffffff', '#e5484d', '#ff7a59', '#4ea3ff', '#2fa36b', '#7a4fd0', '#ff7ac6', '#22405f', '#1b1b1b'];
    const LOOKS = {
      character: ['runner', 'dinosaur', 'bigfoot', 'santa'],
      move: ['floss', 'dance', 'wave', 'cheer'],
      skin: ['#f6c9a0', '#ffdfc4', '#e0ac69', '#c68642', '#8d5524', '#5c3a21'],
      hairStyle: ['bun', 'short', 'ponytail', 'bald'],
      hair: ['#4a3020', '#1b1b1b', '#8b5a2b', '#d9b36c', '#b5482f', '#c9c9c9', '#7a4fd0'],
      hat: ['band', 'cap', 'beanie', 'none'],
      hatColor: SWATCH,
      shirt: ['#ff7a59', ...SWATCH.filter(c => c != '#ff7a59')],
      sleeves: ['short', 'long'],
      pants: ['shorts', 'tights'],
      shorts: ['#22405f', ...SWATCH.filter(c => c != '#22405f')],
      shoes: SWATCH,
      poles: ['none', 'poles'],
    };
    const NAMES = { character: 'Character', move: 'Move at a stop', skin: 'Skin', hairStyle: 'Hair', hair: 'Hair colour', hat: 'Headwear', hatColor: 'Headwear colour', shirt: 'Top', sleeves: 'Sleeves', pants: 'Pants', shorts: 'Pants colour', shoes: 'Shoes', poles: 'Poles' };
    const WORDS = { floss: 'Floss', dance: 'Hula', wave: 'Wave', cheer: 'Cheer', runner: 'Runner', dinosaur: 'Dinosaur', bigfoot: 'Bigfoot', santa: 'Santa', bun: 'Bun', short: 'Short', ponytail: 'Ponytail', bald: 'None', band: 'Headband', cap: 'Cap', beanie: 'Beanie', none: 'None', long: 'Long', shorts: 'Shorts', tights: 'Tights', poles: 'Poles' };
    const LOOK_KEY = 'course-runner';
    const look = {}; Object.keys(LOOKS).forEach(k => look[k] = LOOKS[k][0]);
    try { const saved = JSON.parse(localStorage.getItem(LOOK_KEY) || '{}'); Object.keys(LOOKS).forEach(k => { if (LOOKS[k].includes(saved[k])) look[k] = saved[k]; }); } catch (e) { /* no saved design */ }

    const Mt = c => new THREE.MeshLambertMaterial({ color: c }), Mb = c => new THREE.MeshBasicMaterial({ color: c });
    const add = (g, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    const Sph = (r, w, h) => new THREE.SphereGeometry(r, w || 16, h || 12), Cyl = (a, b, h, n) => new THREE.CylinderGeometry(a, b, h, n || 14), Box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
    const WHITE = Mb('#ffffff'), BLACK = Mb('#1b1b1b');
    // an arm or a leg: a group at the joint, so the limb swings from the joint
    const limb = (rig, x, y, len, r, mat, end, endMat) => { const p = new THREE.Group(); p.position.set(x, y, 0); rig.add(p); add(p, Cyl(r, r * .9, len, 10), mat, 0, -len / 2, 0); const e = add(p, end, endMat, 0, -len - .6, 0); return [p, e]; };
    const eyes = (head, x, y, z, r) => [-x, x].forEach(ex => { add(head, Sph(r, 10, 8), BLACK, ex, y, z); add(head, Sph(r / 3, 6, 6), WHITE, ex + r / 3, y + r * .45, z + r * .9); });

    // a person. The designer and Santa both use it, with different materials and parts.
    function person(m, o) {
      const group = new THREE.Group(), rig = new THREE.Group(); group.add(rig);
      add(rig, Cyl(4.2, 4.8, 10, 16), m.shirt, 0, 15.5, 0);
      add(rig, Sph(4.2, 16, 10), m.shirt, 0, 20.4, 0).scale.y = .45;
      add(rig, Cyl(4.9, 4.9, 3.4, 16), m.pants, 0, 10.6, 0);
      const head = new THREE.Group(); head.position.y = 28; rig.add(head);
      add(head, Sph(7, 24, 18), m.skin, 0, 0, 0);
      if (o.hairStyle != 'bald' && o.hat != 'cap' && o.hat != 'beanie' && !o.santa) add(head, new THREE.SphereGeometry(7.25, 24, 18, 0, Math.PI * 2, 0, Math.PI * .42), m.hair, 0, .4, -.6);
      if (o.hairStyle == 'bun') add(head, Sph(2.1, 10, 8), m.hair, 0, 3.2, -7).scale.set(1, 1.4, 1);
      if (o.hairStyle == 'ponytail') { const t = add(head, Sph(1.9, 10, 8), m.hair, 0, -2.4, -7.6); t.scale.set(1, 3, 1); t.rotation.x = -.35; }
      if (o.hat == 'band') add(head, new THREE.TorusGeometry(7.05, 1.05, 8, 28), m.hat, 0, 1.9, 0).rotation.x = Math.PI / 2;
      if (o.hat == 'cap') { add(head, new THREE.SphereGeometry(7.45, 24, 14, 0, Math.PI * 2, 0, Math.PI * .4), m.hat, 0, .6, 0); add(head, new THREE.CylinderGeometry(4.6, 4.6, .7, 20, 1, false, -Math.PI / 2, Math.PI), m.hat, 0, 2.6, 6.2); }
      if (o.hat == 'beanie') { add(head, new THREE.SphereGeometry(7.5, 24, 14, 0, Math.PI * 2, 0, Math.PI * .47), m.hat, 0, .3, -.2); add(head, new THREE.TorusGeometry(7.15, 1.2, 8, 28), m.hat, 0, 1.2, -.2).rotation.x = Math.PI / 2; add(head, Sph(1.9, 10, 8), m.hat, 0, 8.2, -.2); }
      eyes(head, 2.5, -.2, 6.55, 1.05);
      [-2.5, 2.5].forEach(x => add(head, Sph(1.2, 10, 8), Mb('#ff9b9b'), x * 1.55, -2.2, 5.6).scale.z = .4);
      if (o.santa) {
        // red hat with a white brim and a white ball, a beard, a belt and white trim
        const hat = add(head, new THREE.ConeGeometry(6.9, 12, 20), m.shirt, 0, 8.6, -1.4); hat.rotation.x = -.35;
        add(head, new THREE.TorusGeometry(7.0, 1.5, 8, 28), WHITE, 0, 3.4, -.2).rotation.x = Math.PI / 2;
        add(head, Sph(2, 10, 8), WHITE, 0, 13.6, -5.2);
        add(head, Sph(4.6, 16, 12), WHITE, 0, -4.4, 4.2).scale.set(1.15, 1, .7);
        add(head, Sph(1.3, 10, 8), Mb('#e9a08a'), 0, -1.6, 7);
        add(rig, Cyl(5.05, 5.05, 1.5, 16), BLACK, 0, 12.6, 0); add(rig, Box(2.6, 2.2, .5), Mb('#f3c623'), 0, 12.6, 5);
        add(rig, Cyl(5.1, 5.1, 1.1, 16), WHITE, 0, 9.2, 0); add(rig, Box(1.6, 8, .4), WHITE, 0, 17, 4.5);
      } else {
        const smile = add(head, new THREE.TorusGeometry(1.4, .32, 6, 16, Math.PI), Mb('#7a2b2b'), 0, -2.6, 6.6); smile.rotation.z = Math.PI;
        add(rig, Box(4.6, 3.6, .4), WHITE, 0, 15.8, 4.6); add(rig, Box(2.8, .6, .2), Mb('#22405f'), 0, 15.6, 4.85); // race bib
      }
      const [legL, shoeL] = limb(rig, -2.2, 10, 8.6, 1.7, m.leg, Box(3.2, 2.2, 5.4), m.shoes), [legR, shoeR] = limb(rig, 2.2, 10, 8.6, 1.7, m.leg, Box(3.2, 2.2, 5.4), m.shoes);
      shoeL.position.z = shoeR.position.z = 1;
      const [armL] = limb(rig, -5.4, 19.6, 7.6, 1.35, m.arm, Sph(1.7, 10, 8), o.santa ? WHITE : m.skin), [armR] = limb(rig, 5.4, 19.6, 7.6, 1.35, m.arm, Sph(1.7, 10, 8), o.santa ? WHITE : m.skin);
      if (o.poles == 'poles') [armL, armR].forEach(a => { add(a, Cyl(.38, .3, 16, 8), Mb('#c9ced6'), 0, -13.2, 1.2).rotation.x = .12; add(a, Cyl(.6, .6, 3, 8), BLACK, 0, -7, .4).rotation.x = .12; });
      return { group, rig, head, legL, legR, armL, armR, poles: o.poles == 'poles' };
    }
    function bigfoot() {
      const fur = Mt('#5b3a21'), face = Mt('#8a6242'), dark = Mt('#3d2615');
      const group = new THREE.Group(), rig = new THREE.Group(); group.add(rig);
      add(rig, Cyl(6.4, 7, 13, 16), fur, 0, 17, 0); add(rig, Sph(6.4, 16, 10), fur, 0, 23.4, 0).scale.y = .55;
      add(rig, Sph(4.6, 14, 10), face, 0, 17.5, 3.6).scale.set(1, 1.2, .6);
      const head = new THREE.Group(); head.position.y = 30.5; rig.add(head);
      add(head, Sph(6, 20, 16), fur, 0, 0, 0).scale.set(1, 1.18, 1);
      add(head, Sph(4.3, 16, 12), face, 0, -1, 2.6).scale.set(1, 1, .75);
      add(head, Box(7.4, 1.4, 1.6), dark, 0, 1.5, 5.1); eyes(head, 2, .1, 5.5, .8);
      add(head, Sph(1, 8, 8), dark, 0, -1.6, 6); add(head, Box(3.2, .5, .3), dark, 0, -3.4, 5.4);
      const [legL, footL] = limb(rig, -3.2, 11, 9, 2.7, fur, Box(4.8, 2.4, 8.4), dark), [legR, footR] = limb(rig, 3.2, 11, 9, 2.7, fur, Box(4.8, 2.4, 8.4), dark);
      footL.position.z = footR.position.z = 2;
      const [armL] = limb(rig, -7.8, 22.5, 12, 2.1, fur, Sph(2.5, 10, 8), dark), [armR] = limb(rig, 7.8, 22.5, 12, 2.1, fur, Sph(2.5, 10, 8), dark);
      return { group, rig, head, legL, legR, armL, armR };
    }
    function dinosaur() {
      const skin = Mt('#4caf50'), belly = Mt('#cfe8a3'), spike = Mt('#ff9800');
      const group = new THREE.Group(), rig = new THREE.Group(); group.add(rig);
      add(rig, Sph(7, 18, 14), skin, 0, 17, -1).scale.set(1, 1.2, 1.3);
      add(rig, Sph(5.6, 16, 12), belly, 0, 16, 2.6).scale.set(.85, 1.1, 1);
      const tail = add(rig, new THREE.ConeGeometry(4.6, 18, 14), skin, 0, 13, -13); tail.rotation.x = -Math.PI / 2 - .25;
      [[23.5, -5.2], [19.5, -8.6], [15.5, -11.4], [13, -15.5]].forEach(([y, z], k) => add(rig, new THREE.ConeGeometry(1.5 - k * .15, 3.4 - k * .3, 8), spike, 0, y, z).rotation.x = -.7 - k * .25);
      const head = new THREE.Group(); head.position.set(0, 28, 3); rig.add(head);
      add(head, Sph(5.6, 18, 14), skin, 0, 0, 0).scale.set(1, .92, 1.1);
      add(head, Sph(4, 16, 12), skin, 0, -1.4, 6).scale.set(1, .7, 1.35);
      add(head, Box(6.2, .9, 6.4), WHITE, 0, -3.6, 6.2); add(head, Sph(3.6, 14, 10), skin, 0, -4.9, 5.6).scale.set(.95, .4, 1.35);
      [-1.4, 1.4].forEach(x => add(head, Sph(.5, 6, 6), BLACK, x, -.2, 11));
      [-3.2, 3.2].forEach(x => { add(head, Sph(1.7, 10, 8), WHITE, x, 2.6, 3.6); add(head, Sph(.9, 8, 8), BLACK, x * 1.1, 2.8, 4.9); });
      [3.4, 0].forEach((y, k) => add(head, new THREE.ConeGeometry(1.3, 2.8, 8), spike, 0, 5.2 - k * 1.2, -1.6 - k * 3).rotation.x = -.5 - k * .5);
      const [legL, footL] = limb(rig, -3.9, 11, 8.6, 2.6, skin, Box(4.4, 2.2, 7.2), skin), [legR, footR] = limb(rig, 3.9, 11, 8.6, 2.6, skin, Box(4.4, 2.2, 7.2), skin);
      footL.position.z = footR.position.z = 1.8;
      const [armL] = limb(rig, -5.6, 19, 4.4, 1.1, skin, Sph(1.3, 8, 8), skin), [armR] = limb(rig, 5.6, 19, 4.4, 1.1, skin, Sph(1.3, 8, 8), skin);
      armL.position.z = armR.position.z = 4.5;
      return { group, rig, head, legL, legR, armL, armR, shortArms: true };
    }

    // the runner on the map and the runner in the designer share these materials
    const mats = { skin: Mt('#fff'), shirt: Mt('#fff'), pants: Mt('#fff'), shoes: Mt('#fff'), hair: Mt('#fff'), hat: Mt('#fff'), arm: Mt('#fff'), leg: Mt('#fff') };
    const SANTA = { skin: Mt('#f6c9a0'), shirt: Mt('#c1272d'), pants: Mt('#c1272d'), shoes: Mt('#1b1b1b'), hair: Mt('#ffffff'), hat: Mt('#c1272d'), arm: Mt('#c1272d'), leg: Mt('#c1272d') };
    const build = () => look.character == 'dinosaur' ? dinosaur() : look.character == 'bigfoot' ? bigfoot() : look.character == 'santa' ? person(SANTA, { santa: true }) : person(mats, look);
    // a slot is one place that shows the runner. The model in it changes with the design.
    const slots = [];
    const slot = () => { const s = { holder: new THREE.Group(), r: null, phase: 0 }; slots.push(s); return s; };
    function applyLook() {
      ['skin', 'shirt', 'shoes', 'hair'].forEach(k => mats[k].color.set(look[k])); mats.hat.color.set(look.hatColor); mats.pants.color.set(look.shorts);
      mats.arm.color.set(look.sleeves == 'long' ? look.shirt : look.skin); mats.leg.color.set(look.pants == 'tights' ? look.shorts : look.skin);
      slots.forEach(s => {
        if (s.r) { s.holder.remove(s.r.group); s.r.group.traverse(o => o.geometry && o.geometry.dispose()); }
        s.r = build(); s.holder.add(s.r.group);
      });
    }
    // move the arms and legs: a run when the runner moves, and the move from the design when the runner stands
    function pose(s, dt, moving) {
      const r = s.r; s.phase += dt * (moving ? 11 : 2.2); const ph = s.phase, arm = r.shortArms ? .5 : .9, mv = look.move;
      // only the floss, the hula and the cheer use these, so they go back to zero each frame
      r.rig.position.x = r.rig.rotation.y = r.rig.rotation.z = r.legL.rotation.z = r.legR.rotation.z = 0;
      if (moving) { const sw = Math.sin(ph); r.legL.rotation.x = sw * .85; r.legR.rotation.x = -sw * .85; r.armL.rotation.x = -sw * arm; r.armR.rotation.x = sw * arm; r.armL.rotation.z = -.25; r.armR.rotation.z = .25; r.rig.position.y = Math.abs(Math.cos(ph)) * 2.6; r.rig.rotation.x = .12; r.head.rotation.z = 0; return; }
      [r.legL, r.legR, r.armL, r.armR, r.rig].forEach(o => o.rotation.x *= .85);
      r.armL.rotation.z = -.25; r.armR.rotation.z = .25; r.rig.position.y = Math.sin(ph) * .5; r.head.rotation.z = Math.sin(ph * 1.2) * .12;
      if (mv == 'dance') {
        // a hula: the hips swing from side to side, the feet stay in place, and the two arms flow to one side, then to the other side
        const hip = Math.sin(ph * 3), side = Math.sin(ph * .75), reach = r.shortArms ? .6 : .9;
        // the body moves to the side and leans back to the middle, so the hips go out and the head stays in place. The legs lean the other way, so the feet stay in place.
        r.rig.position.x = hip * 4.5; r.rig.position.y = -Math.abs(hip) * .5; r.rig.rotation.z = hip * .18; r.rig.rotation.y = side * .2;
        r.legL.rotation.z = r.legR.rotation.z = -hip * .5; r.head.rotation.z = -hip * .18 + side * .12;
        if (!r.poles) {
          r.armL.rotation.z = -.5 + side * reach; r.armR.rotation.z = .5 + side * reach;
          r.armL.rotation.x = -.55 + Math.sin(ph * 4) * .18; r.armR.rotation.x = -.55 + Math.sin(ph * 4 + 1.6) * .18;
        }
      } else if (mv == 'floss') {
        // the floss: the hips go to one side and the two straight arms go to the other side. The arms go in front of the body, then behind it, in turn.
        const sw = Math.sin(ph * 4.2), front = Math.cos(ph * 2.1), reach = r.shortArms ? .5 : .8;
        r.rig.position.x = sw * 3.6; r.rig.position.y = -Math.abs(sw) * .4; r.rig.rotation.z = sw * .14;
        r.legL.rotation.z = r.legR.rotation.z = -sw * .4; r.head.rotation.z = -sw * .14;
        if (!r.poles) { r.armL.rotation.z = -.15 - sw * reach; r.armR.rotation.z = .15 - sw * reach; r.armL.rotation.x = r.armR.rotation.x = -front * .6; }
      } else if (mv == 'cheer') {
        // jumps with the two arms up and the legs apart
        const j = Math.abs(Math.sin(ph * 1.7));
        r.rig.position.y = j * 6; r.legL.rotation.z = -j * .45; r.legR.rotation.z = j * .45; r.head.rotation.z = 0;
        if (!r.poles) { const w = Math.sin(ph * 10.4) * .15; r.armL.rotation.z = -(2 + j * .7) + w; r.armR.rotation.z = 2 + j * .7 + w; }
      } else if (!r.poles) { r.armR.rotation.x = 0; r.armR.rotation.z = 2.5 + Math.sin(ph * 2.4) * .45; }
      // a runner with poles keeps the poles on the ground, so the arms stay down in each move
    }
    const me = slot(), runner = me.holder; scene.add(runner);
    const halo = new THREE.Mesh(new THREE.RingGeometry(7, 10, 32), new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: .6, side: THREE.DoubleSide })); halo.rotation.x = -Math.PI / 2; scene.add(halo);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(6, 24), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: .3 })); shadow.rotation.x = -Math.PI / 2; runner.add(shadow); shadow.position.y = .3;
    let heading = 0;
    function animRunner(dt, moving) {
      pose(me, dt, moving);
      // the whole runner always faces along the trail, in the direction of the race
      let d = heading - runner.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); runner.rotation.y += d * Math.min(1, dt * 6);
      const sc = clamp(cam.position.distanceTo(runner.position) / 300, 1, 7); runner.scale.setScalar(sc); halo.scale.setScalar(sc * (1 + .12 * Math.sin(me.phase * 3)));
    }

    // runner designer: a small 3D view of the runner and one row of choices for each part
    {
      const box = $('lookOpts'), pcv = $('lookCv');
      const draw = () => {
        // the parts of the runner show only for the "Runner" character
        box.innerHTML = Object.keys(LOOKS).filter(k => k == 'character' || k == 'move' || look.character == 'runner').map(k => `<div class="lk"><span>${NAMES[k]}</span><div role="radiogroup" aria-label="${NAMES[k]}">${LOOKS[k].map(v => v[0] == '#'
          ? `<button type="button" class="sw" role="radio" aria-checked="${look[k] == v}" aria-label="${NAMES[k]} ${v}" data-k="${k}" data-v="${v}" style="background:${v}"></button>`
          : `<button type="button" class="ch" role="radio" aria-checked="${look[k] == v}" data-k="${k}" data-v="${v}">${WORDS[v]}</button>`).join('')}</div></div>`).join('');
      };
      // the small view shows the run for 4 seconds, then the move at a stop for 4 seconds. A new move shows immediately.
      let showT = 0;
      box.onclick = e => { const b = e.target.closest('button[data-k]'); if (!b) return; look[b.dataset.k] = b.dataset.v; if (b.dataset.k == 'move') showT = 4; try { localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch (err) { /* private mode */ } applyLook(); draw(); };
      $('lookReset').onclick = () => { Object.keys(LOOKS).forEach(k => look[k] = LOOKS[k][0]); try { localStorage.removeItem(LOOK_KEY); } catch (err) { /* private mode */ } applyLook(); draw(); };
      draw(); $('lookSec').hidden = false; $('optLook').hidden = false; $('optBtn').hidden = false;

      // the small view draws only while it is on the screen
      const model = slot();
      const pR = new THREE.WebGLRenderer({ canvas: pcv, antialias: true, alpha: true }); pR.setPixelRatio(Math.min(2, devicePixelRatio));
      const pScene = new THREE.Scene(), pCam = new THREE.PerspectiveCamera(30, 1, 1, 500);
      pScene.add(new THREE.HemisphereLight('#f4f0dc', '#203024', .7)); const pSun = new THREE.DirectionalLight('#fff4d8', .9); pSun.position.set(-40, 80, 60); pScene.add(pSun);
      pScene.add(model.holder); pCam.position.set(0, 27, 104); pCam.lookAt(0, 18, 0);
      let seen = false, pLast = 0, turn = .5, grab = null;
      new IntersectionObserver(es => { seen = es[0].isIntersecting; if (seen) { pLast = performance.now(); requestAnimationFrame(pLoop); } }).observe(pcv);
      function pLoop(now) {
        if (!seen) return; const dt = Math.min(.1, (now - pLast) / 1000); pLast = now;
        const w = pcv.clientWidth, h = pcv.clientHeight; if (pcv.width != Math.round(w * pR.getPixelRatio())) { pR.setSize(w, h, false); pCam.aspect = w / h; pCam.updateProjectionMatrix(); }
        if (!grab) turn += dt * .5; model.holder.rotation.y = turn; showT += dt; pose(model, dt, showT % 8 < 4); pR.render(pScene, pCam); requestAnimationFrame(pLoop);
      }
      // drag to turn the runner
      pcv.addEventListener('pointerdown', e => { grab = { x: e.clientX, t: turn }; pcv.setPointerCapture(e.pointerId); });
      pcv.addEventListener('pointermove', e => { if (grab) turn = grab.t + (e.clientX - grab.x) * .02; });
      pcv.addEventListener('pointerup', () => grab = null); pcv.addEventListener('pointercancel', () => grab = null);
    }
    applyLook();

    // pins: one for each place. Stops at the same place share a pin.
    const LOCS = [];
    STOPS.forEach((s, k) => { if (s.lat == null) return; let L = LOCS.find(l => dm(l, s) < 250); if (!L) { L = { lat: s.lat, lon: s.lon, visits: [] }; LOCS.push(L); } L.visits.push(k); });
    LOCS.forEach(L => {
      const ids = []; L.visits.forEach(k => { if (k && k != LAST && !ids.includes(STOPS[k].id)) ids.push(STOPS[k].id); });
      const s = L.visits.includes(0), f = L.visits.includes(LAST);
      if (s || f) ids.unshift(s && f ? 'Start/Finish' : s ? 'Start' : 'Finish');
      L.text = ids.join(' · ');
    });
    LMS.forEach(L => LOCS.push({ lat: L.lat, lon: L.lon, lm: 1, text: L.label || L.name, visits: [] }));
    const labels = $('labels');
    LOCS.forEach((L, n) => { const e = document.createElement('div'); e.className = 'pin' + (L.lm ? ' cc' : ''); e.textContent = L.text; e.onclick = ev => { ev.stopPropagation(); goPin(n); }; labels.appendChild(e); L.el = e; });
    RL.forEach(L => { const e = document.createElement('div'); e.className = 'pin rd' + (L.local ? ' lo' : ''); e.textContent = L.name; e.style.display = 'none'; labels.appendChild(e); L.el = e; });
    const pinPos = L => new THREE.Vector3(xOf(L.lon), yOf(demAt(L.lat, L.lon)) + lift + 14, zOf(L.lat));

    // camera: the overview frames the whole track
    let cur = 0, anim = null;
    const box = P.reduce((b, p) => ({ x0: Math.min(b.x0, xOf(p.lon)), x1: Math.max(b.x1, xOf(p.lon)), z0: Math.min(b.z0, zOf(p.lat)), z1: Math.max(b.z1, zOf(p.lat)), alt: b.alt + p.alt / P.length }), { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, alt: 0 });
    // the two views: the overview shows the whole course, and the point of view stays behind the runner
    // In the point of view the camera starts behind the runner. When the visitor zooms or turns the camera,
    // povFree goes on: the camera then keeps the visitor's distance and angle, and only moves with the runner.
    let povFree = false;
    function setView(pov) { follow = pov; if (!pov) povFree = false; $('ov').setAttribute('aria-checked', !pov); $('pov').setAttribute('aria-checked', pov); }
    ctl.addEventListener('start', () => { if (follow) povFree = true; });
    function frameOverview() {
      setView(false);
      const k = Math.max(1, 1 / cam.aspect) * Math.max(.35, Math.max(box.x1 - box.x0, (box.z1 - box.z0) * 1.25) / 1240) // a course that is long from north to south needs more distance;
      const cx = (box.x0 + box.x1) / 2, cz = (box.z0 + box.z1) / 2, y = yOf(box.alt);
      ctl.target.set(cx, y, cz); cam.position.set(cx, y + 1650 * k, cz + 700 * k); ctl.update();
    }
    $('load').remove();
    function resize() { const w = stage.clientWidth, h = stage.clientHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    new ResizeObserver(resize).observe(stage); resize(); frameOverview();
    function place(i) {
      const a = posAt(i), b = posAt(Math.min(i + 1, P.length - 1)), f = i < cum.length - 1 ? (dist - cum[i]) / Math.max(1, cum[i + 1] - cum[i]) : 0;
      runner.position.lerpVectors(a, b, f); /* feet on the trail line, not below the ground */ halo.position.copy(runner.position); halo.position.y += .6;
      const A = posAt(Math.max(0, i - 3)), B = posAt(Math.min(P.length - 1, i + 3)); if (B.distanceToSquared(A) > 1) heading = Math.atan2(B.x - A.x, B.z - A.z);
    }

    // side panel: one stop at a time
    function showStop(k) {
      const s = STOPS[k], p = STOPS[k - 1];
      let h = `<span class="cnt">${k == 0 ? 'Start line' : k == LAST ? 'Finish line' : 'Aid stop ' + k + ' of ' + (LAST - 1)}</span><h3>${k == 0 ? 'Start' : k == LAST ? 'Finish' : esc(s.id) + ' · ' + esc(s.name)}</h3><div class="sk"><div><b>${esc(s.dist)}</b><span>${DWORD}</span></div>${s.cutoff ? `<div><b>${clock(s.cutoff)}</b><span>cutoff</span></div>` : ''}${p ? CLIMB ? `<div><b>+${esc(s.gain)} ${EU}</b><span>climb in ${(s.dist - p.dist).toFixed(1)} ${DU}</span></div>` : `<div><b>${(s.dist - p.dist).toFixed(1)} ${DU}</b><span>from the last stop</span></div>` : ''}</div>${s.note ? `<p>${esc(s.note)}</p>` : ''}`;
      (p ? LAND.filter(L => L[0] > p.dist && L[0] < s.dist) : []).forEach(L => h += `<p class="lm"><b>Passed ${esc(L[1])}:</b> ${esc(L[2])}</p>`);
      if (k < LAST) { const n = STOPS[k + 1]; h += `<div class="nx"><span>Next: ${esc(stopName(k + 1))}${k + 1 != LAST && n.name ? ' ' + esc(n.name) : ''}</span><div class="sk"><div><b>${(n.dist - s.dist).toFixed(1)} ${DU}</b><span>distance</span></div>${CLIMB ? `<div><b>+${esc(n.gain)} ${EU}</b><span>climb</span></div><div><b>−${esc(n.loss)} ${EU}</b><span>descent</span></div>` : ''}</div></div>`; }
      if (k > 0) h += `<div class="tg">${s.services ? `<span>${esc(s.services)}</span>` : ''}${s.crew ? `<span>${esc(s.crew)}</span>` : ''}${s.dropBag ? `<span>Drop bag #${esc(s.dropBag)}</span>` : ''}</div>`;
      $('scb').innerHTML = h; $('prev').disabled = k == 0; $('next').disabled = false; $('next').textContent = k == LAST ? '↺ Start over' : k == 0 ? 'Start the Race!' : 'Next: ' + stopName(k + 1) + ' ▶';
      $('next').classList.toggle('go', k == 0); // the button bounces at the start line
    }
    function goStop(k) {
      if (anim) return; if (k > LAST) k = 0; if (k < 0) return;
      if (k == 0) { dist = 0; place(0); cur = 0; drawCursor(); showStop(0); return; }
      const s = STOPS[k]; $('scb').innerHTML = `<span class="cnt">On the move</span><h3>Heading to ${k == LAST ? 'the finish' : esc(s.id) + ' ' + esc(s.name)}…</h3>`; $('prev').disabled = true; $('next').disabled = true; $('next').classList.remove('go');
      anim = { a: dist, b: s.d, t: 0, dur: Math.min(4.5, 1.2 + Math.abs(s.d - dist) / TOT * 16), k }; cur = k;
    }
    function goPin(n) { const L = LOCS[n]; if (!L.visits.length) return; const v = L.visits.find(k => k > cur); goStop(v === undefined ? L.visits[0] : v); }
    jump.stop = goStop;
    jump.near = m => { let b = 0; STOPS.forEach((s, k) => { if (Math.abs(s.dist - m) < Math.abs(STOPS[b].dist - m)) b = k; }); goStop(b); };
    // run speed: how fast the runner goes from one stop to the next. Each click goes to the next step: 1x, 2x, 4x, 8x, then 1x again. The browser keeps the choice.
    const SPEEDS = { 1: .25, 2: .5, 4: 1, 8: 2 }, STEPS = [1, 2, 4, 8], SPEED_KEY = 'course-speed-x'; let speed = 1;
    try { const v = +localStorage.getItem(SPEED_KEY); if (SPEEDS[v]) speed = v; } catch (err) { /* private mode */ }
    const showSpeed = () => { $('speed').textContent = speed + 'x'; $('speed').setAttribute('aria-label', 'Run speed ' + speed + 'x. Click to change.'); };
    $('speed').onclick = () => { speed = STEPS[(STEPS.indexOf(speed) + 1) % STEPS.length]; try { localStorage.setItem(SPEED_KEY, speed); } catch (err) { /* private mode */ } showSpeed(); };
    showSpeed();
    $('next').onclick = () => goStop(cur + 1); $('prev').onclick = () => goStop(cur - 1); $('ov').onclick = frameOverview; $('pov').onclick = () => { povFree = false; setView(true); };
    addEventListener('keydown', e => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; if (e.key == 'ArrowRight') { e.preventDefault(); goStop(cur + 1); } if (e.key == 'ArrowLeft') { e.preventDefault(); goStop(cur - 1); } });
    place(0); showStop(0);

    // hover elevation
    const ray = new THREE.Raycaster(), mv = new THREE.Vector2(), tip = $('tip');
    cv.addEventListener('pointermove', e => {
      if (e.pointerType != 'mouse') { tip.style.display = 'none'; return; }
      const r = cv.getBoundingClientRect(); mv.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(mv, cam);
      const h = ray.intersectObject(terr)[0]; if (!h) { tip.style.display = 'none'; return; }
      const lon = LON0 + (h.point.x + MX * S / 2) / (KX * S), lat = LAT0 + (MZ * S / 2 - h.point.z) / (KZ * S);
      tip.textContent = num(Math.round(elevOut(demAt(lat, lon)))) + ' ' + EU; tip.style.left = (e.clientX - r.left + 12) + 'px'; tip.style.top = (e.clientY - r.top + 12) + 'px'; tip.style.display = 'block';
    });
    cv.addEventListener('pointerleave', () => tip.style.display = 'none');

    // Keep a camera position above the terrain. The position goes up when it is too near the ground,
    // and when a hill between the camera and its target hides the target.
    function aboveGround(pos, target) {
      pos.y = Math.max(pos.y, groundY(pos.x, pos.z) + 22);
      for (const t of [.25, .5, .75]) {
        const x = target.x + (pos.x - target.x) * t, z = target.z + (pos.z - target.z) * t, need = groundY(x, z) + 8 - (target.y + (pos.y - target.y) * t);
        if (need > 0) pos.y += need / t;
      }
      return pos;
    }
    const v = new THREE.Vector3(), camOff = new THREE.Vector3(); let last = performance.now();
    const hit = (r, placed) => placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
    function loop(now) {
      const dt = Math.min(.1, (now - last) / 1000); last = now;
      if (anim) { anim.t += dt * SPEEDS[speed]; const f = Math.min(1, anim.t / anim.dur), e = f < .5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2; dist = anim.a + (anim.b - anim.a) * e; place(idxAt(dist)); drawCursor(); if (f >= 1) { const k = anim.k; anim = null; showStop(k); } }
      animRunner(dt, !!anim);
      if (follow && povFree) {
        // move the camera and its target by the same step, so the visitor's zoom and angle stay
        camOff.copy(runner.position).sub(ctl.target).multiplyScalar(.12); ctl.target.add(camOff); cam.position.add(camOff); ctl.update();
        aboveGround(cam.position, ctl.target); cam.lookAt(ctl.target);
      } else if (follow) {
        const i = idxAt(dist), a = posAt(Math.max(0, i - 8)), b = posAt(Math.min(P.length - 1, i + 8)); const dir = b.sub(a).setY(0); if (dir.lengthSq() > 1e-6) dir.normalize(); else dir.set(0, 0, -1);
        camOff.copy(dir).multiplyScalar(-190).add(new THREE.Vector3(0, 125, 0));
        cam.position.lerp(aboveGround(runner.position.clone().add(camOff), runner.position), .05); ctl.target.lerp(runner.position, .12);
        aboveGround(cam.position, ctl.target); cam.lookAt(ctl.target);
      } else { ctl.update(); aboveGround(cam.position, ctl.target); cam.lookAt(ctl.target); }
      R.render(scene, cam);
      const w = stage.clientWidth, h = stage.clientHeight;
      const camDist = cam.position.distanceTo(ctl.target), far = camDist > 1300, placed = [];
      // the course line gets thinner as the camera gets near. A small change does not make a new line.
      const half = clamp(camDist / 260, HALF_NEAR, HALF); if (Math.abs(half - lineHalf) > lineHalf * .06) setLineWidth(half);
      // runner's box on screen, so a label that would cover the runner moves above the head
      const rs = runner.scale.x, rf = v.copy(runner.position).project(cam), rx = (rf.x + 1) / 2 * w, ry1 = (1 - rf.y) / 2 * h, rz = rf.z; v.copy(runner.position); v.y += 37 * rs; v.project(cam); const ry0 = Math.min(ry1, (1 - v.y) / 2 * h), rhw = Math.max(10, (ry1 - ry0) * .3);
      LOCS.forEach(L => {
        v.copy(pinPos(L)).project(cam); let on = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && !(L.lm && far); const x = (v.x + 1) / 2 * w; let y = (1 - v.y) / 2 * h;
        if (on) { if (!L.w) { L.el.style.display = ''; L.w = L.el.offsetWidth || 40; L.h = L.el.offsetHeight || 18; } if (rz < 1 && x + L.w / 2 > rx - rhw && x - L.w / 2 < rx + rhw && y > ry0 - 4 && y - L.h < ry1) y = ry0 - 4; const r = [x - L.w / 2, y - L.h, x + L.w / 2, y]; if (hit(r, placed)) on = false; else placed.push(r); }
        L.el.style.display = on ? '' : 'none'; if (on) { L.el.style.left = x + 'px'; L.el.style.top = y + 'px'; }
      });
      RL.forEach(L => {
        let on = roadsOn;
        if (on) {
          v.set(xOf(L.lon), yOf(demAt(L.lat, L.lon)) + lift + 6, zOf(L.lat)); on = !L.within || cam.position.distanceTo(v) < L.within; v.project(cam); on = on && v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
          if (on) { if (!L.w) { L.el.style.display = ''; L.w = L.el.offsetWidth || 50; L.h = L.el.offsetHeight || 16; } const r = [x - L.w / 2, y - L.h, x + L.w / 2, y]; if (hit(r, placed) || x + L.w / 2 > rx - rhw && x - L.w / 2 < rx + rhw && y > ry0 && y - L.h < ry1) on = false; else { placed.push(r); L.el.style.left = x + 'px'; L.el.style.top = y + 'px'; } }
        }
        L.el.style.display = on ? '' : 'none';
      });
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  // ---------- elevation profile ----------
  const svg = $('prof'); let PX = null;
  const altLo = Math.min(...P.map(p => p.alt)), altHi = Math.max(...P.map(p => p.alt));
  function drawProf() {
    const w = svg.clientWidth, h = svg.clientHeight, l = 40, r = 8, t = 26, b = 22;
    const eLo = elevOut(altLo), eHi = elevOut(altHi), pad = Math.max(1, (eHi - eLo) * .1), lo = Math.floor((eLo - pad) / 10) * 10, hi = Math.ceil((eHi + pad) / 10) * 10;
    const X = m => l + (w - l - r) * m / DIST, Y = f => t + (h - t - b) * (1 - (f - lo) / (hi - lo)); PX = { X, Y, l, r, w };
    let o = '';
    const eStep = nearest([10, 20, 50, 100, 200, 500, 1000, 2000], (hi - lo) / 2);
    for (let f = Math.ceil((lo + 1) / eStep) * eStep; f < hi; f += eStep) o += `<line x1="${l}" x2="${w - r}" y1="${Y(f)}" y2="${Y(f)}" stroke="#ffffff22"/><text x="${l - 6}" y="${Y(f) + 4}" fill="#a9b6a7" font-size="11" text-anchor="end">${f}</text>`;
    const dStep = nearest([1, 2, 5, 10, 20, 25, 50, 100], DIST / 5);
    for (let m = 0; m <= DIST; m += dStep) o += `<text x="${X(m)}" y="${h - 6}" fill="#a9b6a7" font-size="11" text-anchor="middle">${m}${m + dStep > DIST ? ' ' + DU : ''}</text>`;
    SEC.forEach(s => {
      if (s.b <= s.a) return;
      let d = `M${X(distOf(cum[s.a]))},${Y(lo)}`; const step = Math.max(1, Math.round((s.b - s.a) / Math.max(20, (X(distOf(cum[s.b])) - X(distOf(cum[s.a]))) / 2)));
      for (let i = s.a; i <= s.b; i += step) d += `L${X(distOf(cum[i])).toFixed(1)},${Y(elevOut(P[i].alt)).toFixed(1)}`;
      d += `L${X(distOf(cum[s.b]))},${Y(elevOut(P[s.b].alt))}L${X(distOf(cum[s.b]))},${Y(lo)}Z`; o += `<path d="${d}" fill="${s.col}" fill-opacity=".55" stroke="${s.col}" stroke-width="1.2"/>`;
    });
    STOPS.forEach((s, k) => { if (k == 0) return; const x = X(s.dist); o += `<line x1="${x}" x2="${x}" y1="${t - 4}" y2="${h - b}" stroke="#ffffff30" stroke-dasharray="2 3"/>`; if (w > 520 || k % 2 == 0) o += `<text x="${x}" y="${t - 8}" fill="#dfe5d8" font-size="10" text-anchor="middle">${k == LAST ? 'Fin' : esc(s.id.replace(/^AS/, ''))}</text>`; });
    o += `<line id="cur" y1="${t - 4}" y2="${h - b}" stroke="#fff" stroke-width="2"/><circle id="curd" r="5" fill="${ACCENT}" stroke="#111"/>`;
    svg.innerHTML = o; drawCursor();
  }
  function drawCursor() { if (!PX) return; const c = $('cur'), d = $('curd'); if (!c) return; const x = PX.X(distOf(dist)), i = idxAt(dist); c.setAttribute('x1', x); c.setAttribute('x2', x); d.setAttribute('cx', x); d.setAttribute('cy', PX.Y(elevOut(P[i].alt))); }
  new ResizeObserver(drawProf).observe(svg);
  // jump.stop and jump.near move the runner. The 3D block sets them. They do nothing when 3D did not load.
  function jump() {}
  let drag = false; const pick = e => { const r = svg.getBoundingClientRect(); const m = clamp((e.clientX - r.left - PX.l) / (r.width - PX.l - PX.r) * DIST, 0, DIST); if (jump.near) jump.near(m); };
  svg.addEventListener('pointerdown', e => { drag = true; svg.setPointerCapture(e.pointerId); pick(e); }); svg.addEventListener('pointermove', e => { if (drag) pick(e); }); svg.addEventListener('pointerup', () => drag = false);
  const jumpTo = k => { if (jump.stop) jump.stop(k); scrollTo({ top: 0, behavior: 'smooth' }); };

  // ---------- parts ----------
  const parts = D.parts;
  if (parts && parts.items && parts.items.length) {
    $('partsSec').hidden = false; $('partsTitle').textContent = parts.title || 'The course in parts'; $('partsLede').textContent = parts.lede || 'Tap a part to jump the runner there.';
    $('parts').innerHTML = parts.items.map((p, k) => `<div class="part" style="--c:${kindColor(p.kind)}" data-k="${k}" tabindex="0" role="button"><h3>${esc(p.name)}</h3><div class="k"><div><b>${esc(p.length)} ${DU}</b><span>${DU == 'mi' ? 'miles' : 'km'} ${esc(p.range)}</span></div><div><b>+${num(p.gain)} ${EU}</b><span>${Math.round(p.gain / p.length)} ${EU} per ${DWORD}</span></div></div><p>${esc(p.text)}</p></div>`).join('');
    document.querySelectorAll('.part').forEach(el => { const go = () => jumpTo(parts.items[el.dataset.k].fromStop || 0); el.onclick = go; el.onkeydown = e => { if (e.key == 'Enter' || e.key == ' ') { e.preventDefault(); go(); } }; });
    const bars = parts.climbBars || [], top = Math.max(1, ...bars.map(b => b.gain));
    if (bars.length) $('bars').innerHTML = `<div class="note">Where the ${D.climb != null ? num(D.climb) + ' ' + EU + ' of ' : ''}climbing is</div>` + bars.map(b => `<div class="bar" style="--c:${kindColor(b.kind)}"><span>${esc(b.label)}</span><div style="width:${b.gain / top * 100}%"></div><span>${num(b.gain)} ${EU}</span></div>`).join('');
  }

  // ---------- aid table ----------
  $('aidDist').textContent = DU == 'mi' ? 'Mile' : 'Km';
  $('aid').tBodies[0].innerHTML = STOPS.map((s, k) => `<tr data-k="${k}"><td>${esc(stopName(k))}</td><td class="n">${esc(s.dist)}</td><td>${esc(s.name)}${s.turnaround ? ' <span class="tag">turnaround</span>' : ''}</td><td class="n">${s.cutoff ? clock(s.cutoff) : '—'}</td><td class="n">${k && CLIMB ? '+' + esc(s.gain) + ' ' + EU : ''}</td><td class="n">${k && CLIMB ? '−' + esc(s.loss) + ' ' + EU : ''}</td><td>${k && s.services ? `<span class="tag">${esc(s.services)}</span>` : ''}${k && s.crew ? `<span class="tag">${esc(s.crew)}</span>` : ''}${s.dropBag ? '<span class="tag">Drop bag #' + esc(s.dropBag) + '</span>' : ''}</td></tr>`).join('');
  document.querySelectorAll('#aid tbody tr').forEach(tr => tr.onclick = () => jumpTo(+tr.dataset.k));
  if (D.aidNote) { $('aidNote').hidden = false; $('aidNote').textContent = D.aidNote; }

  // ---------- ground and sources ----------
  if (D.ground && D.ground.items && D.ground.items.length) {
    $('groundSec').hidden = false; $('groundTitle').textContent = D.ground.title || 'What the ground is like';
    $('ground').innerHTML = D.ground.items.map(g => `<div><h3>${esc(g.title)}</h3><p>${esc(g.text)}</p></div>`).join('');
  }
  if (D.credits) { $('credits').hidden = false; $('credits').textContent = D.credits; }
  const src = (D.sources || []).map(s => `<a href="${esc(safeUrl(s.url))}">${esc(s.label)}</a>`);
  if (D.satellite) src.push('Aerial imagery: USDA NAIP, from the <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS National Map</a>');
  if (D.roads) src.push('Roads © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors');
  $('sources').innerHTML = (src.length ? 'Sources: ' + src.join(' · ') + '. ' : '') + 'Check the race site for current-year details.';
}
})();
