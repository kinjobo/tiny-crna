// Simuliran promet: regionalni avtobusi po približnem voznem redu in osebni avtomobili na glavni cesti.
// Vozni red NI uradni (javno dostopnega odprtega GTFS za Koroško ni): odhodi so ponazoritev.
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
const CAR_COLORS = ['#c8102e', '#1f4e79', '#e6e6e6', '#2b2b2b', '#7a7f85', '#3d6b3d', '#d9a400', '#8c3b2a'];
function carModel(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.9, 1.8), new THREE.MeshLambertMaterial({ color }));
  body.position.y = 0.75;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 1.6), new THREE.MeshLambertMaterial({ color: '#2a3238' }));
  cabin.position.set(-0.2, 1.5, 0);
  g.add(body, cabin);
  return g;
}

// gostota prometa čez dan (avtomobilov na uro v vsako smer)
const carsPerHour = h => [2, 1, 1, 1, 2, 8, 22, 30, 18, 14, 14, 15, 18, 16, 22, 28, 26, 18, 14, 10, 7, 5, 4, 3][h];
const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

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
  const cars = [];
  for (let i = 0; i < 40; i++) { const c = carModel(CAR_COLORS[i % CAR_COLORS.length]); c.visible = false; group.add(c); cars.push(c); }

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

      // avtomobili: vsaka minuta ima nekaj »rež« za vozila v vsako smer na glavni progi
      const line = main, epochSec = c.epochSec, tzSec = c.tzSec;
      let ci = 0;
      if (line) {
        const slot = 20; // s
        for (const [r, salt] of [[line.outR, 1], [line.inR, 2]]) {
          const travel = r.length / 14; // ~50 km/h
          // reže so vezane na zvezen čas, gostota pa na uro odhoda posamezne reže (brez skokov ob polni uri in polnoči)
          const first = Math.floor((epochSec - travel - slot) / slot), last = Math.floor(epochSec / slot);
          for (let k = first; k <= last && ci < cars.length; k++) {
            const hour = Math.floor((((k * slot + tzSec) % 86400) + 86400) % 86400 / 3600);
            if (hash((k % 100000) * 7 + salt) > carsPerHour(hour) / 3600 * slot) continue;
            const el = epochSec - k * slot - hash((k % 100000) + salt * 13) * slot;
            if (el < 0 || el > travel) continue;
            const car = cars[ci++];
            place(car, r, el * 14);
            car.visible = true;
          }
        }
      }
      for (; ci < cars.length; ci++) cars[ci].visible = false;
    },
    pick(raycaster) {
      const hit = raycaster.intersectObjects(active, true)[0];
      if (!hit) return null;
      let o = hit.object;
      while (o && !o.userData.info) o = o.parent;
      return o?.userData.info ? { ...o.userData.info, distance: hit.distance } : null;
    }
  };
  return group;
}
