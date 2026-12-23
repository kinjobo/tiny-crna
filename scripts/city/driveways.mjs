// Ocenjeni dovozi do hiš, ki jih OSM nima: od roba hiše do najbližje ceste, kolovoza ali dovozne poti.
// Ravna črta, širina 3 m; le če je cesta 3–60 m stran, črta ne seka drugih stavb in ni prestrma.
// Z ortofotom (surface) med kandidati izberemo črto, ki poteka po utrjeni površini (sivo, makadam);
// če take ni (do hiše vodi le trata ali gozd), dovoza ne rišemo.
// Vse je OCENA (est: 1); dovozi iz OSM (service=driveway) ostanejo, kot so.

const DRIVABLE = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'track']);
// ni hiša (gospodarska poslopja, garaže, cerkve …): dovoza ne rišemo
const NOT_HOME = /industrial|church|chapel|shed|garage|tower|cabin|cowshed|farm_auxiliary|barn|hut|kiosk|roof|transformer|greenhouse|ruins/;
const MIN = 3, MAX = 60, WIDTH = 3, CELL = 50, MAX_GRADE = 0.3;
const STEP = 2, MIN_PAVED = 0.5, SLACK = 30, MAX_TRY = 400;

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  const qx = ax + t * dx, qy = ay + t * dy;
  return [Math.hypot(px - qx, py - qy), qx, qy];
}
const inRing = (x, y, ring) => {
  let c = false;
  for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
    const [xi, yi] = ring[i], [xk, yk] = ring[k];
    if ((yi > y) !== (yk > y) && x < ((xk - xi) * (y - yi)) / (yk - yi) + xi) c = !c;
  }
  return c;
};

// roads: OSM ceste (lokalno); buildings: stavbe modela; heightAt(x, y): višina tal (lokalno) za preverbo naklona;
// surface(x, y): delež utrjene površine 0–1 po ortofotu, null = ne vemo (senca), undefined = ni ortofota
export function driveways(roads, buildings, heightAt, surface) {
  // povprečni delež utrjenosti vzdolž črte (brez dela pod cesto); undefined = ni podatkov
  const paved = (ax, ay, bx, by, cut) => {
    const L = Math.hypot(bx - ax, by - ay);
    let sum = 0, known = 0, n = 0;
    for (let t = 1; t <= L - cut; t += 1.5) {
      const v = surface(ax + (bx - ax) * t / L, ay + (by - ay) * t / L);
      if (v === undefined) return undefined;
      n++; if (v !== null) { sum += v; known++; }
    }
    if (!n) return 1;
    return known >= 0.3 * n ? sum / known : 0.4;
  };
  // mreža odsekov voznih cest
  const segs = new Map(), key = (i, j) => `${i},${j}`;
  for (const r of roads) {
    if (!DRIVABLE.has(r.k)) continue;
    for (let n = 1; n < r.pts.length; n++) {
      const [ax, ay] = r.pts[n - 1], [bx, by] = r.pts[n];
      const s = [ax, ay, bx, by, (r.w || 3) / 2];
      for (let i = Math.floor((Math.min(ax, bx) - MAX) / CELL); i <= Math.floor((Math.max(ax, bx) + MAX) / CELL); i++)
        for (let j = Math.floor((Math.min(ay, by) - MAX) / CELL); j <= Math.floor((Math.max(ay, by) + MAX) / CELL); j++)
          (segs.get(key(i, j)) || segs.set(key(i, j), []).get(key(i, j))).push(s);
    }
  }
  const homes = buildings.filter(b => !b.part).map(b => {
    const ring = [];
    for (let i = 0; i < b.fp.length; i += 2) ring.push([b.anchor[0] + b.fp[i], b.anchor[1] + b.fp[i + 1]]);
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
    return { b, ring, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  const bcells = new Map();
  for (const h of homes) {
    for (let i = Math.floor(h.bbox[0] / CELL); i <= Math.floor(h.bbox[2] / CELL); i++)
      for (let j = Math.floor(h.bbox[1] / CELL); j <= Math.floor(h.bbox[3] / CELL); j++) (bcells.get(key(i, j)) || bcells.set(key(i, j), []).get(key(i, j))).push(h);
  }
  const crossesOther = (self, ax, ay, bx, by) => {
    const L = Math.hypot(bx - ax, by - ay), n = Math.max(2, Math.ceil(L));
    for (let k = 1; k < n; k++) {
      const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n;
      for (const h of bcells.get(key(Math.floor(x / CELL), Math.floor(y / CELL))) || []) {
        if (h === self) continue;
        const [x0, y0, x1, y1] = h.bbox;
        if (x >= x0 - 0.5 && x <= x1 + 0.5 && y >= y0 - 0.5 && y <= y1 + 0.5 && inRing(x, y, h.ring)) return true;
      }
    }
    return false;
  };

  const out = [];
  let skipped = { touch: 0, far: 0, cross: 0, steep: 0, grass: 0 };
  for (const h of homes) {
    const { b, ring } = h;
    const area = (h.bbox[2] - h.bbox[0]) * (h.bbox[3] - h.bbox[1]);
    if (NOT_HOME.test(`${b.type || ''} ${b.amenity || ''}`) || area < 40) continue;
    // najbližji par (oglišče ali sredina stranice hiše) – (točka na cesti), od roba cestišča
    let best = null;
    const cand = [];
    for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) cand.push(ring[i], [(ring[i][0] + ring[k][0]) / 2, (ring[i][1] + ring[k][1]) / 2]);
    const cx = Math.floor((h.bbox[0] + h.bbox[2]) / 2 / CELL), cy = Math.floor((h.bbox[1] + h.bbox[3]) / 2 / CELL);
    const near = segs.get(key(cx, cy)) || [];
    for (const s of near) {
      for (const [px, py] of cand) {
        const [d, qx, qy] = segDist(px, py, s[0], s[1], s[2], s[3]);
        const edge = d - s[4];
        if (!best || edge < best.edge) best = { edge, px, py, qx, qy, hw: s[4] };
      }
    }
    if (!best || best.edge < MIN) { skipped.touch++; continue; }
    if (best.edge > MAX) { skipped.far++; continue; }
    // kandidati: vsaka točka hiše × pravokotnica in točke na cesti vsake STEP m, do SLACK m daljši od najkrajšega
    const pairs = [];
    for (const s of near) {
      const sl = Math.hypot(s[2] - s[0], s[3] - s[1]), qs = [];
      for (let t = 0; t <= sl; t += STEP) qs.push([s[0] + (s[2] - s[0]) * t / (sl || 1), s[1] + (s[3] - s[1]) * t / (sl || 1)]);
      for (const [px, py] of cand) {
        const [, fx, fy] = segDist(px, py, s[0], s[1], s[2], s[3]);
        for (const [qx, qy] of [[fx, fy], ...qs]) {
          const edge = Math.hypot(qx - px, qy - py) - s[4];
          if (edge >= MIN && edge <= Math.min(MAX, best.edge + SLACK)) pairs.push({ edge, px, py, qx, qy, hw: s[4] });
        }
      }
    }
    pairs.sort((a, b) => a.edge - b.edge);
    let pick = null, why = 'cross';
    for (const c of pairs.slice(0, surface ? MAX_TRY : 1)) {
      const L = Math.hypot(c.qx - c.px, c.qy - c.py);
      if (pick && c.edge >= pick.score) break; // daljši ne more biti boljši
      if (crossesOther(h, c.px, c.py, c.qx, c.qy)) continue;
      if (heightAt && Math.abs(heightAt(c.qx, c.qy) - heightAt(c.px, c.py)) / L > MAX_GRADE) { if (why === 'cross') why = 'steep'; continue; }
      const p = surface ? paved(c.px, c.py, c.qx, c.qy, c.hw + 0.5) : undefined;
      if (p !== undefined && p < MIN_PAVED) { why = 'grass'; continue; }
      const score = c.edge * (p === undefined ? 1 : 1 + 2 * (1 - p));
      if (!pick || score < pick.score) pick = { ...c, score };
    }
    if (!pick) { skipped[why]++; continue; }
    best = pick;
    const L = Math.hypot(best.qx - best.px, best.qy - best.py);
    // začetek tik ob hiši (0,5 m ven), konec na sredini ceste
    const ux = (best.qx - best.px) / L, uy = (best.qy - best.py) / L;
    out.push({ k: 'service', w: WIDTH, est: 1, pts: [[+(best.px + ux * 0.5).toFixed(1), +(best.py + uy * 0.5).toFixed(1)], [+best.qx.toFixed(1), +best.qy.toFixed(1)]] });
  }
  return { roads: out, skipped };
}
