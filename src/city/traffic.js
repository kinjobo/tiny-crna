// Simuliran promet: regionalni avtobusi po voznem redu (GTFS IJPP) ter osebna in tovorna vozila po štetju
// prometa DRSI (povprečni letni dnevni promet in sestava vozil za vsak odsek državne ceste v modelu).
import * as THREE from 'three';

const MAIN = new Set(['secondary', 'tertiary']);
const key = p => `${p[0]},${p[1]}`;

// --- graf cest in najkrajša pot ------------------------------------------------------------------
function buildGraph(roads, kinds) {
  const nodes = new Map(); // key -> { p, edges: [{ to, len }] }
  const node = p => { const k = key(p); if (!nodes.has(k)) nodes.set(k, { p, edges: [] }); return nodes.get(k); };
  for (const r of roads) {
    if (!kinds.has(r.k)) continue;
    for (let i = 1; i < r.pts.length; i++) {
      const a = node(r.pts[i - 1]), b = node(r.pts[i]);
      const len = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]);
      a.edges.push({ to: b, len });
      if (!r.o) b.edges.push({ to: a, len }); // enosmerne ceste (krožišče) le v smeri risanja
    }
  }
  return nodes;
}
const nearest = (nodes, [x, y]) => { let best = null, d = Infinity; for (const n of nodes.values()) { const dd = Math.hypot(n.p[0] - x, n.p[1] - y); if (dd < d) { d = dd; best = n; } } return best; };
function shortestPath(nodes, from, to) {
  const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
  const queue = [from];
  while (queue.length) {
    let bi = 0;
    for (let i = 1; i < queue.length; i++) if (dist.get(queue[i]) < dist.get(queue[bi])) bi = i;
    const n = queue.splice(bi, 1)[0];
    if (done.has(n)) continue;
    done.add(n);
    if (n === to) break;
    for (const { to: m, len } of n.edges) {
      const nd = dist.get(n) + len;
      if (nd < (dist.get(m) ?? Infinity)) { dist.set(m, nd); prev.set(m, n); queue.push(m); }
    }
  }
  if (!done.has(to)) return null;
  const path = [];
  for (let n = to; n; n = prev.get(n)) path.unshift(n.p);
  return path;
}

// pot z razdaljami; zamik na desni vozni pas
function makeRoute(pts, terrain, elev0, laneOffset) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const length = cum.at(-1);
  function at(s, out, dir) {
    s = Math.max(0, Math.min(length, s));
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
    const l = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / l;
    const dx = (x2 - x1) / l, dy = (y2 - y1) / l;
    const x = x1 + (x2 - x1) * t + dy * laneOffset, y = y1 + (y2 - y1) * t - dx * laneOffset;
    out.set(x, terrain.heightAt(x, y) - elev0, -y);
    dir.set(dx, 0, -dy);
    return out;
  }
  return { pts, cum, length, at };
}

// --- vozni red ------------------------------------------------------------------------------------
// Avtobusi vozijo po nacionalnem voznem redu (GTFS IJPP, DUJPP, CC BY-SA 4.0; glej scripts/city/buses.mjs).
// Geometrija je cesta iz OSM (natančnejša od oblike v GTFS), časi in postajališča so iz GTFS.
const pad = n => String(n).padStart(2, '0');
export const fmtTime = s => `${Math.floor(s / 3600) % 24}:${pad(Math.floor(s % 3600 / 60))}`;

function busModel() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(11, 2.6, 2.5), new THREE.MeshLambertMaterial({ color: '#2f8f83' }));
  g.userData.body = body.material;
  body.position.y = 1.75;
  const band = new THREE.Mesh(new THREE.BoxGeometry(11.04, 0.9, 2.54), new THREE.MeshLambertMaterial({ color: '#1c2a33', emissive: '#ffe2a8', emissiveIntensity: 0 }));
  band.position.y = 2.25;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.25, 2.3), new THREE.MeshLambertMaterial({ color: '#e9eef0' }));
  roof.position.y = 3.15;
  g.add(body, band, roof);
  g.userData.windows = band.material;
  return g;
}
// --- osebna in tovorna vozila ------------------------------------------------------------------------
// Poenostavljeni modeli: os x kaže naprej, izhodišče je na sredini vozila na cesti.
const CAR_COLORS = ['#c8102e', '#1f4e79', '#e6e6e6', '#2b2b2b', '#7a7f85', '#3d6b3d', '#d9a400', '#8c3b2a', '#f2f2f2', '#4a4f55'];
const mats = new Map(), geoms = new Map();
const mat = color => { if (!mats.has(color)) mats.set(color, new THREE.MeshLambertMaterial({ color })); return mats.get(color); };
const box = (x, y, z) => { const k = `${x}|${y}|${z}`; if (!geoms.has(k)) geoms.set(k, new THREE.BoxGeometry(x, y, z)); return geoms.get(k); };
// žarometi in zadnje luči: skupna materiala, vidna le ponoči
const HEAD = new THREE.MeshBasicMaterial({ color: '#fff3c4' }), TAIL = new THREE.MeshBasicMaterial({ color: '#ff2a12' });
HEAD.visible = TAIL.visible = false;
const GLASS = '#2a3238';
const part = (g, geo, m, x, y, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
const headLights = (g, x, y, half) => { for (const s of [-1, 1]) part(g, box(0.08, 0.18, 0.3), HEAD, x, y, s * (half - 0.25)); };
const tailLights = (g, x, y, half) => { for (const s of [-1, 1]) part(g, box(0.08, 0.16, 0.26), TAIL, x, y, s * (half - 0.22)); };
// tovornjak s kabino spredaj: dolžina len, sredina vozila v izhodišču (ox premakne celoto)
function truck(g, i, len, ox = 0) {
  const front = ox + len / 2;
  part(g, box(2.3, 2.9, 2.5), mat(['#c8102e', '#e6e6e6', '#2f5d8a', '#d9a400'][i % 4]), front - 1.15, 1.95);
  part(g, box(0.1, 0.9, 2.3), mat(GLASS), front + 0.01, 2.55);
  part(g, box(len - 2.5, 2.4, 2.5), mat(['#7a7f85', '#b5651d', '#5b6b4a', '#c9ccd0'][i % 4]), front - 2.5 - (len - 2.5) / 2, 1.9); // zaboj ali prekucnik
  headLights(g, front + 0.02, 0.9, 1.25);
}
const VEHICLES = {
  car(i) {
    const g = new THREE.Group();
    part(g, box(4.2, 0.9, 1.8), mat(CAR_COLORS[i % CAR_COLORS.length]), 0, 0.75);
    part(g, box(2.2, 0.7, 1.6), mat(GLASS), -0.2, 1.5);
    headLights(g, 2.11, 0.85, 0.9); tailLights(g, -2.11, 0.9, 0.9);
    return g;
  },
  van(i) { // lahko tovorno vozilo do 3,5 t
    const g = new THREE.Group();
    part(g, box(5.2, 1.9, 2.0), mat(['#f2f2f2', '#d9dde0', '#1f4e79', '#c8102e', '#f2f2f2'][i % 5]), 0, 1.35);
    part(g, box(0.9, 0.7, 1.9), mat(GLASS), 2.2, 1.75);
    headLights(g, 2.61, 0.85, 1.0); tailLights(g, -2.61, 0.9, 1.0);
    return g;
  },
  medium(i) { // srednje tovorno vozilo 3,5–7 t
    const g = new THREE.Group();
    part(g, box(1.9, 2.2, 2.2), mat(['#e6e6e6', '#1f4e79', '#c8102e'][i % 3]), 2.4, 1.55);
    part(g, box(0.1, 0.7, 2.0), mat(GLASS), 3.36, 2.0);
    part(g, box(4.7, 2.5, 2.4), mat('#d0d4d8'), -0.9, 1.85);
    headLights(g, 3.37, 0.8, 1.1); tailLights(g, -3.26, 0.9, 1.2);
    return g;
  },
  heavy(i) { // težko tovorno vozilo nad 7 t
    const g = new THREE.Group();
    truck(g, i, 8.9);
    tailLights(g, -4.46, 0.9, 1.25);
    return g;
  },
  trailer(i) { // tovornjak s prikolico (skupaj 16,6 m)
    const g = new THREE.Group();
    truck(g, i, 8.9, 3.85);
    part(g, box(0.9, 0.15, 0.3), mat('#333333'), -1.05, 0.8);
    part(g, box(6.8, 2.6, 2.5), mat('#c9ccd0'), -4.9, 2.0);
    tailLights(g, -8.31, 0.9, 1.25);
    return g;
  },
  semi(i) { // vlačilec s polprikolico (16,5 m)
    const g = new THREE.Group();
    part(g, box(2.3, 2.9, 2.5), mat(['#e6e6e6', '#c8102e', '#1f4e79', '#2b2b2b', '#3d6b3d'][i % 5]), 7.1, 2.05);
    part(g, box(0.1, 0.9, 2.3), mat(GLASS), 8.26, 2.65);
    part(g, box(3.0, 0.5, 2.3), mat('#333333'), 5.6, 0.85);
    part(g, box(13.6, 2.7, 2.55), mat(['#d9dde0', '#ffffff', '#5b6b4a', '#1f4e79'][i % 4]), -1.45, 2.55);
    headLights(g, 8.27, 1.0, 1.25); tailLights(g, -8.26, 1.0, 1.27);
    return g;
  },
  moto(i) {
    const g = new THREE.Group();
    part(g, box(2.1, 0.55, 0.45), mat(['#2b2b2b', '#c8102e', '#e6e6e6', '#d9a400'][i % 4]), 0, 0.7);
    part(g, box(0.5, 0.9, 0.45), mat('#3b4048'), -0.25, 1.4);
    part(g, box(0.08, 0.16, 0.18), HEAD, 1.06, 0.9); part(g, box(0.08, 0.12, 0.16), TAIL, -1.06, 0.85);
    return g;
  }
};
// koliko vozil posameznega razreda je največ hkrati na cesti (v konici jih je skupaj ~15–25)
const POOL = { car: 96, van: 16, medium: 6, heavy: 6, trailer: 3, semi: 5, moto: 6 };
const HEAVY_CLASSES = new Set(['medium', 'heavy', 'trailer', 'semi']);

// Porazdelitev dnevnega prometa po urah (lokalni čas) za delavnik, soboto ter nedeljo in praznik: tipični
// potek na regionalnih cestah (jutranja in popoldanska konica), NE meritev števca. Normirano na 1.
const HOURS = {
  work: [0.6, 0.4, 0.3, 0.3, 0.6, 2.0, 5.5, 7.2, 5.8, 5.0, 5.0, 5.3, 5.8, 6.3, 7.6, 8.0, 7.0, 6.2, 5.2, 4.0, 2.8, 2.0, 1.4, 0.9],
  sat: [1.2, 0.8, 0.6, 0.5, 0.6, 1.2, 2.5, 4.0, 5.5, 6.8, 7.5, 7.6, 7.0, 6.4, 6.0, 6.0, 6.0, 5.8, 5.2, 4.3, 3.2, 2.5, 1.8, 1.3],
  sun: [1.5, 1.0, 0.7, 0.5, 0.5, 0.8, 1.5, 2.5, 4.0, 5.8, 7.0, 7.2, 6.5, 6.0, 6.3, 7.0, 7.5, 7.4, 6.6, 5.2, 3.7, 2.6, 1.8, 1.2]
};
for (const k of Object.keys(HOURS)) { const sum = HOURS[k].reduce((a, b) => a + b, 0); HOURS[k] = HOURS[k].map(v => v / sum); }
const DAY = { work: 1.06, sat: 0.9, sun: 0.8 };     // dnevna količina glede na PLDP (letno povprečje vseh dni)
const HEAVY = { work: 1.2, sat: 0.5, sun: 0.08 };   // tovornjaki: ob nedeljah in praznikih omejitev vožnje
// delež voženj iz Črne na odsekih z dnevno migracijo (delavnik): zjutraj na delo, popoldne nazaj
const outShare = h => (h >= 5 && h < 9 ? 0.62 : h >= 13 && h < 18 ? 0.42 : 0.5);

// prazniki in dela prosti dnevi v Sloveniji (nespremenljivi datumi + velikonočni ponedeljek)
const FIXED_HOLIDAYS = new Set(['0101', '0102', '0208', '0427', '0501', '0502', '0625', '0815', '1031', '1101', '1225', '1226']);
function easterMonday(y) { // gregorijanski izračun velike noči (Meeus)
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  const em = new Date(Date.UTC(y, month - 1, day + 1));
  return pad(em.getUTCMonth() + 1) + pad(em.getUTCDate());
}
const dayCacheT = new Map();
// D: zaporedni lokalni dan od 1. 1. 1970 -> { type: 'work' | 'sat' | 'sun', month: 0–11 }
function dayOf(D) {
  let v = dayCacheT.get(D);
  if (v) return v;
  const dt = new Date(D * 86400000), md = pad(dt.getUTCMonth() + 1) + pad(dt.getUTCDate());
  const wd = ((D + 3) % 7 + 7) % 7; // 0 = ponedeljek (1. 1. 1970 je bil četrtek)
  const holiday = FIXED_HOLIDAYS.has(md) || md === easterMonday(dt.getUTCFullYear());
  v = { type: holiday || wd === 6 ? 'sun' : wd === 5 ? 'sat' : 'work', month: dt.getUTCMonth() };
  if (dayCacheT.size > 64) dayCacheT.clear();
  dayCacheT.set(D, v);
  return v;
}
// celoštevilska zgoščevalna funkcija -> [0, 1)
const ihash = (k, salt) => {
  let h = Math.imul(k ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

export function buildTraffic(city, terrain, elev0, gtfs) {
  const group = new THREE.Group();
  group.name = 'traffic';
  const graph = buildGraph(city.osm.roads, MAIN);
  if (!graph.size) return Object.assign(group, { userData: { update() {}, pick: () => null } });

  // glavna cesta: končna postaja v Črni <-> izhod proti Žerjavu in Mežici (sever); vsaka smer svojo pot
  const termStop = gtfs?.stops.find(st => st.n.startsWith('Črna'));
  const term = nearest(graph, termStop ? termStop.p : [0, 0]);
  const exit = nearest(graph, [1331.6, 3412.7]);
  const outPath = shortestPath(graph, term, exit), inPath = shortestPath(graph, exit, term);
  const main = outPath && inPath && outPath.length > 1 && inPath.length > 1
    ? { outR: makeRoute(outPath, terrain, elev0, 1.8), inR: makeRoute(inPath, terrain, elev0, 1.8) } : null;

  // razdalja točke po poti (pravokotna projekcija)
  function along(route, p) {
    let best = Infinity, s = 0;
    for (let i = 1; i < route.pts.length; i++) {
      const [x1, y1] = route.pts[i - 1], [x2, y2] = route.pts[i];
      const l = route.cum[i] - route.cum[i - 1] || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - x1) * (x2 - x1) + (p[1] - y1) * (y2 - y1)) / (l * l)));
      const d = Math.hypot(p[0] - x1 - (x2 - x1) * t, p[1] - y1 - (y2 - y1) * t);
      if (d < best) { best = d; s = route.cum[i - 1] + t * l; }
    }
    return { s, d: best };
  }

  // vožnje iz GTFS -> časovnica [razdalja po OSM poti, prihod, odhod]
  const trips = [];
  if (gtfs && main) {
    const stopS = (route, name) => {
      let best = null;
      for (const st of gtfs.stops) if (st.n === name) { const a = along(route, st.p); if (!best || a.d < best.d) best = a; }
      return best && best.d < 60 ? best.s : null;
    };
    for (const trip of gtfs.trips) {
      const named = trip.t.filter(p => p[3]);
      if (!named.length) continue;
      // smer: v Črno, če prva imenovana točka leži dlje po izhodni poti kot zadnja (ali vožnja pride od zunaj)
      const a = stopS(main.outR, named[0][3]), b = stopS(main.outR, named.at(-1)[3]);
      const inbound = named.length > 1 && a !== null && b !== null ? a > b : trip.t[0][3] === null;
      const route = inbound ? main.inR : main.outR;
      // imenovane točke na položaj postajališča, zunanje z razliko razdalj po obliki GTFS
      const pts = trip.t.map(([d, arr, dep, name]) => ({ d, arr, dep, s: name ? stopS(route, name) : null }));
      for (let i = 0; i < pts.length; i++) {
        if (pts[i].s !== null) continue;
        let ref = null;
        for (let k = 1; k < pts.length && !ref; k++) ref = [pts[i - k], pts[i + k]].find(p => p && p.s !== null) || null;
        pts[i].s = ref ? ref.s + (pts[i].d - ref.d) : null;
      }
      const tl = pts.filter(p => p.s !== null);
      for (let i = 1; i < tl.length; i++) tl[i].s = Math.max(tl[i].s, tl[i - 1].s);
      if (tl.length < 2) continue;
      // avtobus stoji na končni postaji 2 min pred odhodom in 1 min po prihodu
      if (trip.t[0][3]) tl[0].arr = Math.min(tl[0].arr, tl[0].dep - 120);
      if (trip.t.at(-1)[3]) tl.at(-1).dep = Math.max(tl.at(-1).dep, tl.at(-1).arr + 60);
      trips.push({ ...trip, route, inbound, tl, start: tl[0].arr, end: tl.at(-1).dep });
    }
  }
  // ali vožnja s koledarjem sid vozi na dan (YYYYMMDD, dan v tednu 0 = pon)?
  const dayCache = new Map();
  function runs(sid, date, weekday) {
    const k = `${sid}|${date}`;
    if (dayCache.has(k)) return dayCache.get(k);
    const sv = gtfs.services[sid];
    const r = !!sv && !sv.rem.includes(date) && (sv.add.includes(date) || (date >= sv.from && date <= sv.to && sv.d[weekday] === '1'));
    if (dayCache.size > 5000) dayCache.clear();
    dayCache.set(k, r);
    return r;
  }
  const positionAt = (tl, T) => {
    for (let i = 0; i < tl.length; i++) {
      if (T < tl[i].arr) { const p = tl[i - 1]; return p.s + (tl[i].s - p.s) * (T - p.dep) / Math.max(1, tl[i].arr - p.dep); }
      if (T <= tl[i].dep) return tl[i].s;
    }
    return null;
  };

  const buses = [];
  for (let i = 0; i < 8; i++) { const b = busModel(); b.visible = false; group.add(b); buses.push(b); }
  // osebna in tovorna vozila: zaloga modelov po razredih
  const pools = {}, used = {};
  for (const [cls, n] of Object.entries(POOL)) {
    pools[cls] = []; used[cls] = 0;
    for (let i = 0; i < n; i++) { const v = VEHICLES[cls](i); v.visible = false; v.userData.cls = cls; group.add(v); pools[cls].push(v); }
  }
  // pasovi: vsak odsek štetja v obe smeri; dir 0 = iz Črne navzven, 1 = proti Črni.
  // Ulice (ocena, traffic.local): pts od glavne ceste proti koncu ulice; dir 0 = domov, 1 = od doma
  const lanes = [];
  const allLinks = [...(city.traffic?.links || []), ...(city.traffic?.local || [])];
  for (const [li, link] of allLinks.entries()) {
    const classes = Object.keys(POOL).filter(k => link.mix[k] > 0);
    // enosmerna ulica: en pas po sredini, le v smeri pts, z vsem prometom
    for (const dir of link.oneway ? [0] : [0, 1]) {
      const route = makeRoute(dir ? link.pts.slice().reverse() : link.pts, terrain, elev0, link.lane ?? 1.8);
      const L = route.length, Z = Math.min(link.town, L);
      // hitrost v naselju (ob krožišču) in zunaj njega: vsa vozila na pasu vozijo enako, zato se ne prekrivajo
      const segs = dir ? [[L - Z, link.v[1]], [Z, link.v[0]]] : [[Z, link.v[0]], [L - Z, link.v[1]]];
      lanes.push({
        link, dir, route, L, Z, segs, classes, salt: 1000 + li * 16 + dir * 8,
        travel: segs.reduce((t, [len, v]) => t + len / v, 0),
        perDay: (link.pldp - (link.mix.bus || 0)) / (link.oneway ? 1 : 2), // avtobusi vozijo po voznem redu (zgoraj)
        info: link.estimated
          ? { kind: 'vehicle', estimated: true, label: link.label, toward: link.oneway ? 'enosmerna' : dir ? 'glavne ceste' : 'doma', units: link.units, pldp: link.pldp, rate: 0 }
          : { kind: 'vehicle', label: link.label, toward: dir ? 'Črna' : link.far, counter: link.counter, pldp: link.pldp, year: city.traffic.year, rate: 0 }
      });
    }
  }
  // parkirani avtomobili (ocena): ob hišah in na parkiriščih; zasedenost po uri in vrsti dneva,
  // mesta se polnijo po stalnem vrstnem redu (zgoščevalna funkcija), zato avtomobili ne skačejo
  const parked = city.parked || [];
  const parkBody = new THREE.InstancedMesh(new THREE.BoxGeometry(4.2, 0.75, 1.75), new THREE.MeshLambertMaterial({ color: '#ffffff' }), parked.length);
  const parkCab = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.6, 1.6), new THREE.MeshLambertMaterial({ color: '#2a3238' }), parked.length);
  parkBody.castShadow = parkCab.castShadow = true;
  parkBody.frustumCulled = parkCab.frustumCulled = false; // meje instanc niso znane ob prvem izrisu
  const parkMat = [], tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  parked.forEach((pk, i) => {
    const z = terrain.heightAt(pk.p[0], pk.p[1]) - elev0;
    tmpQ.setFromAxisAngle(up, pk.a);
    parkMat.push(tmpQ.clone(), new THREE.Vector3(pk.p[0], z, -pk.p[1]));
    parkBody.setColorAt(i, col.set(CAR_COLORS[Math.floor(ihash(i, 41) * CAR_COLORS.length)]));
  });
  if (parkBody.instanceColor) parkBody.instanceColor.needsUpdate = true;
  group.add(parkBody, parkCab);
  const OCC = {
    home: { work: h => (h < 6 || h >= 19 ? 0.92 : h < 8 || h >= 16 ? 0.7 : 0.5), sat: h => (h < 8 || h >= 19 ? 0.92 : 0.72), sun: h => (h < 9 || h >= 19 ? 0.92 : 0.75) },
    lot: { work: h => (h < 6 || h >= 20 ? 0.12 : h < 8 ? 0.45 : h < 16 ? 0.8 : 0.5), sat: h => (h < 7 || h >= 19 ? 0.1 : 0.6), sun: h => (h < 8 || h >= 19 ? 0.08 : 0.35) }
  };
  let parkKey = null;
  const updateParked = (D, hour) => {
    const day = dayOf(D), k = `${day.type}|${hour}`;
    if (k === parkKey) return;
    parkKey = k;
    parked.forEach((pk, i) => {
      const on = ihash(i, 43) < OCC[pk.k][day.type](hour);
      const q = parkMat[i * 2], p = parkMat[i * 2 + 1];
      tmpS.setScalar(on ? 1 : 0);
      tmpM.compose(tmpP.copy(p).setY(p.y + 0.65), q, tmpS); parkBody.setMatrixAt(i, tmpM);
      // kabina malo nazaj od sredine (vzdolž osi vozila)
      tmpM.compose(tmpP.set(-0.35, 0, 0).applyQuaternion(q).add(p).setY(p.y + 1.3), q, tmpS); parkCab.setMatrixAt(i, tmpM);
    });
    parkBody.instanceMatrix.needsUpdate = parkCab.instanceMatrix.needsUpdate = true;
  };

  const posAt = (ln, e) => { let s = 0; for (const [len, v] of ln.segs) { if (e <= len / v) return s + e * v; e -= len / v; s += len; } return ln.L; };
  const weights = new Float64Array(8);

  const pos = new THREE.Vector3(), dir = new THREE.Vector3(), active = [];
  const place = (obj, route, s) => {
    route.at(s, pos, dir);
    obj.position.copy(pos);
    obj.rotation.set(0, Math.atan2(-dir.z, dir.x), 0);
  };

  group.userData = {
    // c: { daySeconds, date, weekday, prevDate, prevWeekday, night, epochSec, tzSec }
    update(c) {
      active.length = 0;
      let bi = 0;
      // današnje vožnje in včerajšnje po polnoči (časi > 24:00)
      for (const [date, weekday, T] of [[c.date, c.weekday, c.daySeconds], [c.prevDate, c.prevWeekday, c.daySeconds + 86400]]) {
        for (const trip of trips) {
          if (bi >= buses.length) break;
          if (T < trip.start || T > trip.end || !runs(trip.s, date, weekday)) continue;
          const s = positionAt(trip.tl, T);
          if (s === null || s < 0 || s > trip.route.length) continue;
          const bus = buses[bi++];
          place(bus, trip.route, s);
          bus.visible = true;
          bus.userData.body.color.set(trip.c || '#2f8f83');
          bus.userData.windows.emissiveIntensity = c.night > 0.5 ? 1.2 : 0;
          bus.userData.info = trip;
          active.push(bus);
        }
      }
      for (; bi < buses.length; bi++) buses[bi].visible = false;

      // osebna in tovorna vozila: čas je razdeljen na reže po SLOT sekund (najmanjši razmik med vozili v isti
      // smeri); v vsaki reži vozilo z verjetnostjo, ki ustreza pretoku tiste ure po štetju DRSI. Vse je
      // določeno z zgoščevalno funkcijo reže, zato je slika enaka ob vsakem ogledu in brez skokov.
      const SLOT = 3, epochSec = c.epochSec, tzSec = c.tzSec;
      HEAD.visible = TAIL.visible = c.night > 0.5;
      for (const k in used) used[k] = 0;
      const nowLocal = epochSec + tzSec, nowDay = dayOf(Math.floor(nowLocal / 86400)), nowHour = Math.floor((((nowLocal % 86400) + 86400) % 86400) / 3600);
      updateParked(Math.floor(nowLocal / 86400), nowHour);
      for (const ln of lanes) {
        ln.info.rate = (ln.link.oneway ? 1 : 2) * ln.perDay * DAY[nowDay.type] * HOURS[nowDay.type][nowHour];
        const first = Math.floor((epochSec - ln.travel) / SLOT), last = Math.floor(epochSec / SLOT);
        for (let k = first; k <= last; k++) {
          const t0 = k * SLOT, local = t0 + tzSec, D = Math.floor(local / 86400), hour = Math.floor((local - D * 86400) / 3600);
          const day = dayOf(D);
          let rate = ln.perDay * DAY[day.type] * HOURS[day.type][hour]; // vozil na uro v tej smeri
          if (ln.link.commute && day.type === 'work') rate *= 2 * (ln.dir ? 1 - outShare(hour) : outShare(hour));
          if (ihash(k, ln.salt) >= rate * SLOT / 3600) continue;
          const s = posAt(ln, epochSec - t0);
          // del voženj se začne ali konča v naselju (parkirišča, hiše ob cesti), ostale nadaljujejo čez krožišče;
          // na ulicah se vsaka vožnja začne ali konča pri eni od hiš ob ulici
          const u = ihash(k, ln.salt + 1);
          let s0 = 0, s1 = ln.L;
          const stops = ln.link.stops;
          if (stops?.length) {
            const home = stops[Math.min(stops.length - 1, Math.floor(u * stops.length))] * ln.L / ln.link.length;
            if (ln.dir) s0 = ln.L - home; else s1 = home;
          } else if (ihash(k, ln.salt + 2) < ln.link.local) {
            if (ln.dir) s1 = ln.L - u * ln.Z; else s0 = u * ln.Z;
          }
          if (s < s0 || s >= s1) continue;
          // razred vozila po sestavi prometa na odseku; tovornjaki ob koncih tedna in ponoči redkejši, motorji poleti
          let sum = 0;
          for (let i = 0; i < ln.classes.length; i++) {
            const cls = ln.classes[i];
            let w = ln.link.mix[cls];
            if (HEAVY_CLASSES.has(cls)) w *= HEAVY[day.type] * (hour < 5 || hour >= 22 ? 0.4 : 1);
            else if (cls === 'moto') w *= day.month >= 3 && day.month <= 9 ? 1.6 : 0.15;
            sum += w; weights[i] = sum;
          }
          const r = ihash(k, ln.salt + 3) * sum;
          let ci = 0;
          while (ci < ln.classes.length - 1 && weights[ci] < r) ci++;
          const cls = ln.classes[ci], pool = pools[cls];
          if (used[cls] >= pool.length) continue;
          const v = pool[used[cls]++];
          place(v, ln.route, s);
          v.scale.setScalar(Math.max(0.05, Math.min(1, (s - s0) / 8, (s1 - s) / 8)));
          v.visible = true;
          v.userData.info = ln.info;
          active.push(v);
        }
      }
      for (const [cls, pool] of Object.entries(pools)) for (let i = used[cls]; i < pool.length; i++) pool[i].visible = false;
    },
    pick(raycaster) {
      const hit = raycaster.intersectObjects(active, true)[0];
      if (!hit) return null;
      let o = hit.object;
      while (o && !o.userData.info) o = o.parent;
      return o?.userData.info ? { ...o.userData.info, cls: o.userData.cls, distance: hit.distance } : null;
    }
  };
  return group;
}
