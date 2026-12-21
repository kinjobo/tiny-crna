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
export function fitRoof(ring, pts, g, { towerLike = false } = {}) {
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
  if (!(finalTop < 45) || finalTop - finalEave > 20) return null; // nesmiselna prilagoditev
  return { t: model.t, planes, eave: Math.max(2.4, finalEave), within: model.sc.within, coverage, parts, dbg };
}
