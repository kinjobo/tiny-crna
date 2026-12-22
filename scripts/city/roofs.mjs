// Prilagajanje strešnih predlog lidarskim točkam.
// Streha je min nad ravninami h = a x + b y + c (x, y relativno na sidro, h nad tlemi stavbe).

const median = arr => { const s = Float64Array.from(arr).sort(); return s.length ? s[s.length >> 1] : NaN; };
const quantile = (arr, q) => { const s = Float64Array.from(arr).sort(); return s.length ? s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))] : NaN; };

// Konveksna ovojnica (monotona veriga)
function hull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// Pravokotnik najmanjše ploščine: smer (cos, sin), središče, polovični dolžini (L >= Wd)
export function minAreaRect(ring) {
  const h = hull(ring);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const [x1, y1] = h[i], [x2, y2] = h[(i + 1) % h.length];
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 1e-6) continue;
    const c = (x2 - x1) / len, s = (y2 - y1) / len;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of h) {
      const u = x * c + y * s, v = -x * s + y * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, c, s, u0, u1, v0, v1 };
  }
  let { c, s, u0, u1, v0, v1 } = best;
  if (u1 - u0 < v1 - v0) { // dolga os naj bo u
    [c, s] = [-s, c];
    [u0, u1, v0, v1] = [v0, v1, -u1, -u0];
  }
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  return { c, s, cx: uc * c - vc * s, cy: uc * s + vc * c, L: (u1 - u0) / 2, W: (v1 - v0) / 2 };
}

// ravnina v okvirju (u, v): h = A u + B v + C  ->  v (x, y): u = (x-cx)c + (y-cy)s, v = -(x-cx)s + (y-cy)c
function toXY(frame, [A, B, C]) {
  const { c, s, cx, cy } = frame;
  const a = A * c - B * s, b = A * s + B * c;
  return [a, b, C - a * cx - b * cy];
}

function leastSquares(rows, ys, w = null) {
  // majhen sistem normalnih enačb (do 3 neznanke)
  if (!rows.length) return null;
  const n = rows[0].length;
  const M = Array.from({ length: n }, () => new Float64Array(n + 1));
  rows.forEach((r, k) => { const wk = w ? w[k] : 1; for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i][j] += wk * r[i] * r[j]; M[i][n] += wk * r[i] * ys[k]; } });
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-9) return null;
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let j = i; j <= n; j++) M[r][j] -= f * M[i][j]; }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// robustna prilagoditev (IRLS s Huberjevimi utežmi, isti prag kot pri ocenjevanju)
function robustLS(rows, ys) {
  let sol = leastSquares(rows, ys);
  for (let it = 0; it < 4 && sol; it++) {
    const w = rows.map((r, k) => { const res = Math.abs(r.reduce((s, v, i) => s + v * sol[i], 0) - ys[k]); return res <= 0.3 ? 1 : 0.3 / res; });
    sol = leastSquares(rows, ys, w) || sol;
  }
  return sol;
}

const evalPlanesUV = (planes, u, v) => { let h = Infinity; for (const [A, B, C] of planes) h = Math.min(h, A * u + B * v + C); return h; };

function score(planes, samples) {
  const res = samples.map(([u, v, h]) => Math.abs(evalPlanesUV(planes, u, v) - h));
  const huber = res.reduce((s, r) => s + (r <= 0.3 ? 0.5 * r * r : 0.3 * (r - 0.15)), 0) / res.length;
  return { huber, within: res.filter(r => r < 0.5).length / res.length };
}

// Predloge v okvirju (u, v); vrnejo seznam ravnin [A, B, C]
function fitTemplates(samples, frame) {
  const out = [];
  const hs = samples.map(p => p[2]);
  out.push({ t: 'flat', planes: [[0, 0, median(hs)]] });
  for (const axis of ['u', 'v']) {
    const sh = robustLS(samples.map(([u, v]) => axis === 'u' ? [u, 1] : [v, 1]), hs);
    if (sh && Math.abs(sh[0]) <= 1.2) out.push({ t: 'shed', planes: [axis === 'u' ? [sh[0], 0, sh[1]] : [0, sh[0], sh[1]]] });
  }
  // dvokapnica s slemenom vzdolž u (h = r - s|v - v0|) ali vzdolž v
  for (const ridge of ['u', 'v']) {
    const half = ridge === 'u' ? frame.W : frame.L;
    let best = null;
    for (let off = -0.35 * half; off <= 0.35 * half + 1e-9; off += Math.max(0.1, half / 20)) {
      const rows = samples.map(([u, v]) => [1, -Math.abs((ridge === 'u' ? v : u) - off)]);
      const sol = robustLS(rows, hs);
      if (!sol || sol[1] <= 0.05 || sol[1] > 1.8) continue;
      const [r, s] = sol;
      const planes = ridge === 'u'
        ? [[0, -s, r + s * off], [0, s, r - s * off]]
        : [[-s, 0, r + s * off], [s, 0, r - s * off]];
      const sc = score(planes, samples);
      if (!best || sc.huber < best.sc.huber) best = { t: 'gable', planes, sc, r, s, off };
    }
    if (!best) continue;
    out.push(best);
    // štirikapnica: na koncih slemena še ravnini z enakim naklonom
    const L = ridge === 'u' ? frame.L : frame.W;
    let bestHip = null;
    for (let lr = 0; lr < L - 0.5; lr += Math.max(0.25, L / 24)) {
      // h = r - s * max(|v - off|, |u| - lr): višino slemena in naklon ponovno prilagodimo za vse štiri ravnine
      const { off } = best;
      const sol = robustLS(samples.map(([u, v]) => ridge === 'u'
        ? [1, -Math.max(Math.abs(v - off), Math.abs(u) - lr)]
        : [1, -Math.max(Math.abs(u - off), Math.abs(v) - lr)]), hs);
      if (!sol || sol[1] <= 0.05 || sol[1] > 1.8) continue;
      const [r, s] = sol;
      const sides = ridge === 'u'
        ? [[0, -s, r + s * off], [0, s, r - s * off]]
        : [[-s, 0, r + s * off], [s, 0, r - s * off]];
      const ends = ridge === 'u'
        ? [[-s, 0, r + s * lr], [s, 0, r + s * lr]]
        : [[0, -s, r + s * lr], [0, s, r + s * lr]];
      const planes = sides.concat(ends);
      const sc = score(planes, samples);
      if (!bestHip || sc.huber < bestHip.sc.huber) bestHip = { t: 'hip', planes, sc };
    }
    if (bestHip) out.push(bestHip);
  }
  const penalty = { flat: 0, shed: 0.01, gable: 0.015, hip: 0.03 };
  for (const m of out) { m.sc ??= score(m.planes, samples); m.total = m.sc.huber + penalty[m.t]; }
  out.sort((a, b) => a.total - b.total);
  out[0].all = out.map(m => `${m.t}:${m.sc.huber.toFixed(3)}/${m.sc.within.toFixed(2)}`);
  return out[0];
}

function distToRing(x, y, ring) {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2));
    d = Math.min(d, Math.hypot(x - x1 - t * dx, y - y1 - t * dy));
  }
  return d;
}

// pts: [x, y, z, cls] (x, y relativno na sidro), ring: obris relativno na sidro, g: tla stavbe
// span: razpon tal pod obrisom (stavba v pobočju ima lahko vrh visoko nad najnižjimi tlemi)
export function fitRoof(ring, pts, g, { towerLike = false, span = 0 } = {}) {
  const frame = minAreaRect(ring);
  const CELL = 0.5;
  const cells = new Map(), extraCells = new Map();
  let n6 = 0;
  for (let i = 0; i < pts.length; i += 4) if (pts[i + 3] === 6) n6++;
  const area = Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  const useAll = towerLike || n6 < area * 0.8; // premalo točk razreda 6: vzemi tudi neklasificirane
  for (let i = 0; i < pts.length; i += 4) {
    const [x, y, z, cls] = [pts[i], pts[i + 1], pts[i + 2], pts[i + 3]];
    const kx = Math.floor(x / CELL), ky = Math.floor(y / CELL);
    const key = (kx + 50000) * 100000 + (ky + 50000); // odmik: koordinate okoli sidra so lahko negativne
    if (cls === 6 || (useAll && cls <= 1)) {
      if (distToRing(x, y, ring) < 0.4) continue;
      if (!cells.has(key)) cells.set(key, { kx, ky, zs: [] });
      cells.get(key).zs.push(z);
    }
    if (cls === 6 || cls <= 1 || (towerLike && cls === 5)) {
      if (!extraCells.has(key)) extraCells.set(key, { x, y, z });
      else if (extraCells.get(key).z < z) extraCells.set(key, { x, y, z });
    }
  }
  const samples = [];
  for (const { kx, ky, zs } of cells.values()) {
    const x = (kx + 0.5) * CELL, y = (ky + 0.5) * CELL;
    const u = (x - frame.cx) * frame.c + (y - frame.cy) * frame.s, v = -(x - frame.cx) * frame.s + (y - frame.cy) * frame.c;
    samples.push([u, v, median(zs) - g]);
  }
  const coverage = samples.length * CELL * CELL / Math.max(1, area);
  if (samples.length < 12 || coverage < 0.25) return null;

  const usable = samples.filter(s => s[2] > 1);
  if (usable.length < 12) return null;
  let model = fitTemplates(usable, frame);
  if (!model) return null;
  // slaba prilagoditev: ravna streha na mediani zgornjega dela
  const dbg = { all: model.all, n: usable.length, useAll };
  // slaba prilagoditev zapletene strehe: obdržimo poševno predlogo, če je opazno boljša od ravne
  const flatSc = score([[0, 0, median(usable.map(p => p[2]))]], usable);
  const keep = model.t !== 'flat' && model.sc.within >= 0.3 && model.sc.huber < flatSc.huber * 0.85;
  if (model.sc.within < 0.55 && !keep) model = { t: 'flat', planes: [[0, 0, quantile(samples.map(s => s[2]), 0.6)]], sc: { within: 0 } };
  // v strmem pobočju (terasaste stavbe) bi ravna streha zakopala gornjo stran: poševna ravnina v poljubni smeri
  if (span >= 8 && model.t === 'flat') {
    const sol = robustLS(usable.map(([u, v]) => [u, v, 1]), usable.map(p => p[2]));
    const sc = sol && score([sol], usable);
    if (sc && Math.hypot(sol[0], sol[1]) <= 1.5 && sc.huber < flatSc.huber * 0.85) model = { t: 'shed', planes: [sol], sc };
  }
  let planes = model.planes.map(p => toXY(frame, p));
  // streha ne sme biti nižja od 2,4 m nad tlemi
  planes = planes.map(([a, b, c]) => [a, b, c]);
  const hAt = (x, y) => { let h = Infinity; for (const [a, b, c] of planes) h = Math.min(h, a * x + b * y + c); return h; };
  const eave = Math.min(...ring.map(([x, y]) => hAt(x, y)));
  if (eave < 2.4) planes = planes.map(([a, b, c]) => [a, b, c + (2.4 - eave)]);

  // Deli, ki močno štrlijo nad streho (zvoniki, stolpi): gruče celic > 5 m nad modelom
  const parts = [];
  const high = [...extraCells.values()].filter(p => p.z - g - hAt(p.x, p.y) > (towerLike ? 5 : 6));
  const used = new Set();
  for (let i = 0; i < high.length; i++) {
    if (used.has(i)) continue;
    const cluster = [high[i]]; used.add(i);
    for (let k = 0; k < cluster.length; k++) {
      for (let j = 0; j < high.length; j++) {
        if (!used.has(j) && Math.hypot(high[j].x - cluster[k].x, high[j].y - cluster[k].y) <= 1.1) { used.add(j); cluster.push(high[j]); }
      }
    }
    const clusterArea = cluster.length * CELL * CELL;
    if (clusterArea < 9 || clusterArea > 0.4 * area) continue; // dimniki, drobnarije, napačne prilagoditve
    const xs = cluster.map(p => p.x), ys = cluster.map(p => p.y), hs = cluster.map(p => p.z - g);
    const x0 = Math.min(...xs) - 0.25, x1 = Math.max(...xs) + 0.25, y0 = Math.min(...ys) - 0.25, y1 = Math.max(...ys) + 0.25;
    const top = Math.max(...hs), body = quantile(hs, 0.35);
    const cxp = (x0 + x1) / 2, cyp = (y0 + y1) / 2;
    // piramida od vrha do roba na višini kapi: ločen naklon za vsako os
    const rise = Math.max(0.2, top - body);
    const sx = rise / ((x1 - x0) / 2), sy = rise / ((y1 - y0) / 2);
    parts.push({
      fp: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
      planes: [[-sx, 0, top + sx * cxp], [sx, 0, top - sx * cxp], [0, -sy, top + sy * cyp], [0, sy, top - sy * cyp]],
      eave: body
    });
  }
  const finalEave = Math.min(...ring.map(([x, y]) => hAt(x, y)));
  const finalTop = Math.max(...ring.map(([x, y]) => hAt(x, y)), ...samples.map(([u, v]) => hAt(frame.cx + u * frame.c - v * frame.s, frame.cy + u * frame.s + v * frame.c)));
  if (!(finalTop < 45 + span) || finalTop - finalEave > 20 + span) return null; // nesmiselna prilagoditev
  return { t: model.t, planes, eave: Math.max(2.4, finalEave), within: model.sc.within, coverage, parts, dbg };
}

// Streha iz katastra stavb, kadar lidar stavbe ne pozna (novogradnja) ali prilagoditev ne uspe.
// Vrh: H2 (nadmorska višina najvišje točke) nad tlemi g; z lidarskimi vrhovi se ujema na ~1 m
// (mediana −0,6 m). Brez H2 vrh iz števila etaž. Dvokapnica vzdolž dolge osi z naklonom 35°
// (mediana dvokapnic iz lidarja), H1 je v katastru redko izpolnjen.
export function cadastreRoof(ring, { floors, h2 } = {}, g = NaN, span = 0) {
  let top = h2 - g;
  if (!(top >= 2.5 && top <= 45 + span)) top = (floors || 2) * 2.9 + 1.5;
  const frame = minAreaRect(ring);
  const eave = Math.max(2.4, top - Math.min(0.71 * frame.W, 0.45 * top));
  if (top - eave < 0.8 || frame.W < 2) return { t: 'flat', planes: [[0, 0, top]], eave: top };
  const k = (top - eave) / frame.W;
  return { t: 'gable', planes: [toXY(frame, [0, -k, top]), toXY(frame, [0, k, top])], eave };
}

// --- stopničasta streha ---------------------------------------------------------------------------
// Velike stavbe iz več ravnih delov različnih višin (tovarniške hale, terase v pobočju): ena streha
// jih ne opiše. Višine v 2 m mreži (poravnani s stranicami stavbe) razdelimo na ravni (Otsu), stavba
// dobi ravno streho na najnižji ravni, vsaka višja raven pa ravni blok z obrisom iz mreže.
// Vrne { base, parts: [{ fp, h }] } ali null, če stavba nima vsaj dveh izrazitih ravni.
function otsu(vals) { // vals urejene naraščajoče
  const n = vals.length, pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + vals[i];
  let best = null;
  for (let k = 1; k < n; k++) {
    if (vals[k] - vals[k - 1] < 1e-6) continue;
    const m1 = pre[k] / k, m2 = (pre[n] - pre[k]) / (n - k), s = k * (n - k) * (m1 - m2) ** 2;
    if (!best || s > best.s) best = { s, k, t: (vals[k - 1] + vals[k]) / 2, m1, m2 };
  }
  return best;
}
function levelBreaks(vals, minN, depth = 0) {
  if (depth > 2 || vals.length < 2 * minN) return [];
  const b = otsu(vals);
  if (!b || b.k < minN || vals.length - b.k < minN || b.m2 - b.m1 < 4) return [];
  return [...levelBreaks(vals.slice(0, b.k), minN, depth + 1), b.t, ...levelBreaks(vals.slice(b.k), minN, depth + 1)];
}
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// Douglas–Peucker za odprto črto
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts.at(-1)];
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
  let far = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((pts[i][0] - a[0]) * dy - (pts[i][1] - a[1]) * dx) / l;
    if (d > far) { far = d; idx = i; }
  }
  if (far <= tol) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}

export function steppedRoof(ring, pts, g) {
  const frame = minAreaRect(ring), C = 2;
  const nu = Math.max(1, Math.ceil(2 * frame.L / C)), nv = Math.max(1, Math.ceil(2 * frame.W / C));
  const u0 = -frame.L, v0 = -frame.W;
  const uvToXY = (u, v) => [frame.cx + u * frame.c - v * frame.s, frame.cy + u * frame.s + v * frame.c];
  const inside = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const [x, y] = uvToXY(u0 + (i + 0.5) * C, v0 + (j + 0.5) * C);
    inside[j * nu + i] = inRing(x, y, ring) ? 1 : 0;
  }
  // mediana višine nad tlemi na celico (strešne točke: razred 6 in nerazvrščene)
  const zs = Array.from({ length: nu * nv }, () => []);
  for (let k = 0; k < pts.length; k += 4) {
    const cls = pts[k + 3];
    if (!(cls === 6 || cls <= 1)) continue;
    const x = pts[k] - frame.cx, y = pts[k + 1] - frame.cy;
    const i = Math.floor((x * frame.c + y * frame.s - u0) / C), j = Math.floor((-x * frame.s + y * frame.c - v0) / C);
    if (i >= 0 && j >= 0 && i < nu && j < nv && inside[j * nu + i]) zs[j * nu + i].push(pts[k + 2] - g);
  }
  let h = zs.map(a => (a.length >= 2 ? median(a) : NaN));
  // prazne celice v obrisu dobijo mediano znanih sosedov (dva prehoda)
  for (let pass = 0; pass < 2; pass++) {
    const next = h.slice();
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const k = j * nu + i;
      if (!inside[k] || Number.isFinite(h[k])) continue;
      const nb = [];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < nu && jj < nv && Number.isFinite(h[jj * nu + ii])) nb.push(h[jj * nu + ii]);
      }
      if (nb.length >= 3) next[k] = median(nb);
    }
    h = next;
  }
  const vals = [];
  for (let k = 0; k < h.length; k++) if (inside[k] && h[k] > 2) vals.push(h[k]);
  vals.sort((a, b) => a - b);
  const breaks = levelBreaks(vals, Math.max(10, Math.round(vals.length * 0.06)));
  if (!breaks.length) return null;
  const band = v => { let b = 0; while (b < breaks.length && v >= breaks[b]) b++; return b; };
  const base = Math.max(2.4, median(vals.filter(v => band(v) === 0)));

  // morfologija na mreži (8-sosedstvo); celice zunaj obrisa (in mreže) nanjo ne vplivajo, sicer bi
  // erozija odrezala rob višjega dela, ki sega do stene stavbe
  const morph = (m, erode) => {
    const out = new Uint8Array(m.length);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      let all = 1, any = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nu || jj >= nv || !inside[jj * nu + ii]) continue;
        const v = m[jj * nu + ii];
        all &= v; any |= v;
      }
      out[j * nu + i] = erode ? all : any;
    }
    return out;
  };
  const parts = [];
  breaks.forEach((t, li) => {
    let m = new Uint8Array(nu * nv);
    for (let k = 0; k < m.length; k++) m[k] = inside[k] && h[k] >= t ? 1 : 0;
    m = morph(morph(m, false), true); // zapiranje: zapolni drobne vrzeli
    m = morph(morph(m, true), false); // odpiranje: odstrani drobce in tanke izrastke
    for (let k = 0; k < m.length; k++) m[k] &= inside[k];
    // povezane skupine (4-sosedstvo)
    const comp = new Int32Array(nu * nv).fill(-1);
    let nc = 0;
    for (let s = 0; s < m.length; s++) {
      if (!m[s] || comp[s] >= 0) continue;
      const cells = [s]; comp[s] = nc;
      for (let q = 0; q < cells.length; q++) {
        const c = cells[q], i = c % nu, j = (c / nu) | 0;
        for (const [ii, jj] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
          if (ii < 0 || jj < 0 || ii >= nu || jj >= nv) continue;
          const k = jj * nu + ii;
          if (m[k] && comp[k] < 0) { comp[k] = nc; cells.push(k); }
        }
      }
      nc++;
      if (cells.length * C * C < 40) continue;
      // robovi skupine kot usmerjene stranice (skupina na levi), sestavimo v zanke, vzamemo največjo
      const key = (i, j) => j * (nu + 1) + i;
      const edges = new Map();
      const add = (a, b) => { if (!edges.has(a)) edges.set(a, []); edges.get(a).push(b); };
      const isC = (i, j) => i >= 0 && j >= 0 && i < nu && j < nv && comp[j * nu + i] === comp[s];
      for (const c of cells) {
        const i = c % nu, j = (c / nu) | 0;
        if (!isC(i, j - 1)) add(key(i, j), key(i + 1, j));
        if (!isC(i + 1, j)) add(key(i + 1, j), key(i + 1, j + 1));
        if (!isC(i, j + 1)) add(key(i + 1, j + 1), key(i, j + 1));
        if (!isC(i - 1, j)) add(key(i, j + 1), key(i, j));
      }
      let best = null;
      for (const start of [...edges.keys()]) {
        while (edges.get(start)?.length) {
          const loop = [start];
          let cur = edges.get(start).pop();
          while (cur !== start && edges.get(cur)?.length) { loop.push(cur); cur = edges.get(cur).pop(); }
          if (cur === start && (!best || loop.length > best.length)) best = loop;
        }
      }
      if (!best) continue;
      // oglišča zanke (u, v); odstranimo vmesna na ravnih odsekih in poenostavimo
      let poly = best.map(k => [u0 + (k % (nu + 1)) * C, v0 + Math.floor(k / (nu + 1)) * C]);
      poly = poly.filter((p, i) => { const a = poly[(i - 1 + poly.length) % poly.length], b = poly[(i + 1) % poly.length]; return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0; });
      if (poly.length < 3) continue;
      const far = poly.reduce((bi, p, i) => (Math.hypot(p[0] - poly[0][0], p[1] - poly[0][1]) > Math.hypot(poly[bi][0] - poly[0][0], poly[bi][1] - poly[0][1]) ? i : bi), 0);
      poly = [...simplify(poly.slice(0, far + 1), 1.2).slice(0, -1), ...simplify([...poly.slice(far), poly[0]], 1.2).slice(0, -1)];
      if (poly.length < 3) continue;
      // v (x, y); oglišča zunaj obrisa stavbe pripnemo na najbližjo stranico obrisa
      const fp = poly.map(([u, v]) => {
        const [x, y] = uvToXY(u, v);
        if (inRing(x, y, ring)) return [x, y];
        let bestP = [x, y], bd = Infinity;
        for (let a = 0; a < ring.length; a++) {
          const [x1, y1] = ring[a], [x2, y2] = ring[(a + 1) % ring.length];
          const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2));
          const px = x1 + t * dx, py = y1 + t * dy, d = Math.hypot(px - x, py - y);
          if (d < bd) { bd = d; bestP = [px, py]; }
        }
        return bestP;
      });
      // višina bloka: mediana celic te ravni v skupini
      const own = cells.map(c => h[c]).filter(v => band(v) === li + 1);
      parts.push({ fp, h: median(own.length >= 3 ? own : cells.map(c => h[c]).filter(Number.isFinite)), area: cells.length * C * C });
    }
  });
  if (!parts.length) return null;
  parts.sort((a, b) => b.area - a.area);
  return { base, parts: parts.slice(0, 9).filter(p => p.h > base + 1.5) };
}
