// Napisi v prizoru: kraji, vrhovi, ulice/zaselki, reka, znamenitosti.
// HTML nad platnom; prednost imajo pomembnejši napisi, prekrivajoči se in tisti za hribom se skrijejo.
import * as THREE from 'three';

const POI = {
  museum: ['⛏', 'Muzej'], library: ['📚', 'Knjižnica'], restaurant: ['🍽', null], cafe: ['☕', null],
  memorial: ['✦', null], bus_stop: ['🚌', 'Avtobusna postaja'], mineshaft: ['⛏', null], adit: ['⛏', null],
  wayside_shrine: ['✝', null], viewpoint: ['👁', 'Razgled'], playground: ['🛝', 'Igrišče'], atm: ['€', 'Bankomat']
};
const LANDMARK_TYPES = /church|chapel|school|museum|townhall|public|civic|hospital|kindergarten/;

const polyLength = pts => pts.reduce((s, p, i) => i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0);
function pointAlong(pts, frac) {
  let target = polyLength(pts) * frac;
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
    const l = Math.hypot(x2 - x1, y2 - y1);
    if (target <= l) { const t = l ? target / l : 0; return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]; }
    target -= l;
  }
  return pts.at(-1);
}

const placeGroup = pl => (pl.kind === 'TIC' ? 'info' : /gostil|restavr|kavar|picer|okrep|slaščič|bar/i.test(pl.kind) ? 'food' : null);

function collect(city, onBuilding) {
  const items = [];
  const add = (text, cls, priority, x, y, lift, maxDist, icon, onClick) => {
    // isto ime v bližini (npr. postajališče na obeh straneh ceste) prikažemo enkrat
    if (items.some(it => it.text === text && Math.hypot(it.x - x, it.y - y) < 250)) return;
    items.push({ text, cls, priority, x, y, lift, maxDist, icon, onClick });
  };
  const places = city.places || [];
  const index = new Map(city.buildings.map((b, i) => [b.id, i]));
  const open = id => (onBuilding && index.has(id) ? () => onBuilding(index.get(id)) : undefined);
  for (const p of city.osm.pois) {
    const [x, y] = p.p;
    // POI iz OSM, ki ga pokrije kraj s kartico iste vrste (gostinstvo, TIC), izpustimo; druge (knjižnica …) pustimo
    const group = /restaurant|cafe|fast_food|bar|pub/.test(p.k) ? 'food' : p.k === 'information' && p.n === 'TIC' ? 'info' : null;
    if (group && places.some(pl => placeGroup(pl) === group && Math.hypot(pl.p[0] - x, pl.p[1] - y) < 40)) continue;
    if (p.k === 'place' && p.n) add(p.n, 'place', 100, x, y, 30, 1e9);
    else if (p.k === 'peak' && p.n) add(`${p.n}${p.ele ? ` · ${Math.round(p.ele)} m` : ''}`, 'peak', 80, x, y, 6, 1e9, '▲');
    else if (p.k === 'information' && p.n === 'TIC') add('Turistično-informacijski center', 'poi', 50, x, y, 4, 1800, 'ℹ');
    else if (POI[p.k] && (p.n || POI[p.k][1])) add(p.n || POI[p.k][1], 'poi', 45, x, y, 4, 1600, POI[p.k][0]);
  }
  // znamenitosti iz stavb z imenom (cerkev, šola …)
  const seen = new Set();
  for (const b of city.buildings) {
    if (b.part || !b.name || seen.has(b.name)) continue;
    if (!LANDMARK_TYPES.test(`${b.type} ${b.amenity || ''}`) && !/cerkev|šola|muzej|občina|dom/i.test(b.name)) continue;
    seen.add(b.name);
    let cx = 0, cy = 0;
    const n = b.fp.length / 2;
    for (let i = 0; i < b.fp.length; i += 2) { cx += b.fp[i]; cy += b.fp[i + 1]; }
    add(b.name, 'landmark', 70, b.anchor[0] + cx / n, b.anchor[1] + cy / n, b.eave + 6, 3000, /cerkev|kapel/i.test(b.name) ? '✝' : '★', b.places ? open(b.id) : undefined);
  }
  // stadioni
  for (const s of city.stadiums || []) add(s.name, 'landmark', 65, s.c[0], s.c[1], 12, 2500, '⚽');
  // kraji s kartico (gostilne, TIC, občina …): klik odpre kartico stavbe
  for (const pl of places) add(pl.name, 'poi', 52, pl.p[0], pl.p[1], pl.lift, 1800, pl.icon, open(pl.b));
  // ulice in zaselki: najdaljši odsek z istim imenom
  const byName = new Map();
  for (const r of city.osm.roads) {
    if (!r.n) continue;
    const len = polyLength(r.pts);
    if (!byName.has(r.n) || byName.get(r.n).len < len) byName.set(r.n, { len, pts: r.pts });
  }
  for (const [name, { pts, len }] of byName) {
    if (len < 60) continue;
    const [x, y] = pointAlong(pts, 0.5);
    add(name, 'street', 40, x, y, 3, 1400);
  }
  // markirane poti
  const TRAIL_ICON = { hike: '🥾', mtb: '🚵', ferrata: '🧗' };
  for (const t of city.trails?.labels || []) add(t.n, `trail lbl-trail-${t.k}${t.d ? ` lbl-diff-${t.d}` : ''}`, t.d ? 34 : 30, t.p[0], t.p[1], 3, 2200, TRAIL_ICON[t.k]);
  // reke in potoki
  const water = new Map();
  for (const w of city.osm.waterways) {
    if (!w.n) continue;
    const len = polyLength(w.pts);
    if (len > 250 && (!water.has(w.n) || water.get(w.n).len < len)) water.set(w.n, { len, pts: w.pts });
  }
  for (const [name, { pts, len }] of water) {
    const [x, y] = pointAlong(pts, 0.5);
    add(name, 'water', len > 1500 ? 60 : 35, x, y, 2, len > 1500 ? 6000 : 1500);
  }
  return items;
}

export function createLabels(container, city, terrain, elev0, extra = [], onBuilding) {
  // extra: napisi z že znanim položajem v prizoru ({ text, cls, priority, pos, maxDist, icon })
  const items = collect(city, onBuilding).concat(extra).sort((a, b) => b.priority - a.priority);
  for (const it of items) {
    const el = document.createElement('div');
    el.className = `lbl lbl-${it.cls}`;
    if (it.icon) { const i = document.createElement('span'); i.className = 'lbl-icon'; i.textContent = it.icon; el.append(i); }
    el.append(document.createTextNode(it.text));
    if (it.onClick) { el.classList.add('lbl-click'); el.addEventListener('click', it.onClick); }
    container.append(el);
    it.el = el;
    it.pos ??= new THREE.Vector3(it.x, terrain.heightAt(it.x, it.y) - elev0 + it.lift, -it.y);
    it.shown = true;
  }
  // velikosti izmerimo enkrat (en sam izračun postavitve), nato vse skrijemo
  for (const it of items) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; }
  for (const it of items) { it.el.hidden = true; it.shown = false; }
  const v = new THREE.Vector3(), probe = new THREE.Vector3();

  // je napis zakrit s terenom? vzorčimo teren vzdolž žarka od kamere do napisa
  function hiddenByTerrain(camPos, pos) {
    for (let k = 1; k < 16; k++) {
      probe.lerpVectors(camPos, pos, k / 16);
      if (terrain.heightAt(probe.x, -probe.z) - elev0 > probe.y + 2) return true;
    }
    return false;
  }

  return function update(camera, width, height) {
    const boxes = [];
    const camPos = camera.position;
    for (const it of items) {
      let show = camPos.distanceTo(it.pos) < it.maxDist;
      if (show) {
        v.copy(it.pos).project(camera);
        show = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      }
      let x = 0, y = 0;
      if (show) {
        // najprej trki (poceni), šele nato zakritost s terenom
        x = (v.x * 0.5 + 0.5) * width - it.w / 2;
        y = (-v.y * 0.5 + 0.5) * height - it.h;
        const box = [x - 4, y - 2, x + it.w + 4, y + it.h + 2];
        show = !boxes.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) && !hiddenByTerrain(camPos, it.pos);
        if (show) boxes.push(box);
      }
      if (show !== it.shown) { it.el.hidden = !show; it.shown = show; }
      if (show) it.el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    }
  };
}
