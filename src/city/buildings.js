import * as THREE from 'three';
import earcut from 'earcut';

// Stavbe: stene do strehe + strešne ploskve. Streha je funkcija h(x, y) = min_i(a_i x + b_i y + c_i)
// (ravna, enokapnica, dvokapnica, štirikapnica), x, y relativno na sidro stavbe, h nad tlemi.
// Za vsako ravnino obris odrežemo na območje, kjer je ta ravnina najnižja, in ga trianguliramo.

const WALL_COLORS = ['#efe6d6', '#e9dcc6', '#f2ece2', '#e4d6c0', '#ece2cf', '#ddd3c4', '#f0e2cc'];
const ROOF_COLORS = ['#b4553f', '#a3503c', '#8f4b3c', '#6f5a52', '#7b6f68', '#9c6a4f', '#5f6670'];


const hash = n => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

function clipHalfPlane(poly, a, b, c) {
  // ohrani točke, kjer a x + b y + c <= 0
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const fp = a * p[0] + b * p[1] + c, fq = a * q[0] + b * q[1] + c;
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

const roofHeight = (planes, x, y) => {
  let h = Infinity;
  for (const [a, b, c] of planes) h = Math.min(h, a * x + b * y + c);
  return h;
};

export function buildBuildings(city, terrain, elev0) {
  const pos = [], col = [], wall = [], extra = [];
  const ranges = []; // za izbiro: [prvi trikotnik, zadnji trikotnik, indeks stavbe]
  const tops = []; // najvišja točka strehe nad tlemi (za kartico)
  const color = new THREE.Color();
  let tri = 0;

  const pushTri = (A, B, C, rgb, wa, wb, wc, kind, eave, seed, up) => {
    // A, B, C: [X, Y, Z] scene; zagotovi pravo smer normale
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const ok = nx * up[0] + ny * up[1] + nz * up[2] >= 0;
    const order = ok ? [[A, wa], [B, wb], [C, wc]] : [[A, wa], [C, wc], [B, wb]];
    for (const [P, w] of order) {
      pos.push(P[0], P[1], P[2]);
      col.push(rgb.r, rgb.g, rgb.b);
      wall.push(w[0], w[1]);
      extra.push(kind, eave, seed);
    }
    tri++;
  };

  city.buildings.forEach((b, bi) => {
    const t0 = tri;
    const [ax, ay] = b.anchor;
    let ring = [];
    for (let i = 0; i < b.fp.length; i += 2) ring.push([b.fp[i], b.fp[i + 1]]); // fp je že relativen na sidro
    if (ring.length > 3 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop();
    if (ring.length < 3) return;
    // obris v smeri proti urinemu kazalcu
    const area2 = ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
    if (area2 < 0) ring.reverse();

    // tla: višina, na katero se nanaša prilagoditev strehe (deli stolpov si jo delijo s stavbo);
    // stene segajo vsaj meter pod najnižji teren ob obrisu
    let terrMin = Infinity;
    for (const [x, y] of ring) terrMin = Math.min(terrMin, terrain.heightAt(x + ax, y + ay));
    const base = (Number.isFinite(b.z0) ? b.z0 : terrMin) - elev0;
    const sink = Math.max(1, base - (terrMin - elev0) + 1);
    let top = -Infinity;
    // deli stopničaste stavbe (parent) imajo barve matične stavbe
    const cid = b.parent ?? b.id;
    const seed = hash(cid);
    const wallRgb = color.set(b.color?.wall || WALL_COLORS[Math.floor(seed * WALL_COLORS.length)]).clone();
    const roofRgb = new THREE.Color(b.color?.roof || ROOF_COLORS[Math.floor(hash(cid + 7) * ROOF_COLORS.length)]);
    const planes = b.roof.p;
    const S = (x, y, h) => [x + ax, base + h, -(y + ay)];

    // streha: najprej trianguliramo obris (deluje tudi za L/U oblike), nato vsak (konveksen) trikotnik
    // odrežemo na območja posameznih ravnin; konveksen rezultat razdelimo v pahljačo
    const footIdx = earcut(ring.flat());
    for (let k = 0; k < footIdx.length; k += 3) {
      const triangle = [ring[footIdx[k]], ring[footIdx[k + 1]], ring[footIdx[k + 2]]];
      planes.forEach((pl, i) => {
        let region = triangle;
        planes.forEach((other, j) => {
          if (i === j || region.length < 3) return;
          // pl <= other  <=>  (a_i - a_j) x + (b_i - b_j) y + (c_i - c_j) <= 0 (ob enakosti dobi ploskev nižji indeks)
          region = clipHalfPlane(region, pl[0] - other[0], pl[1] - other[1], pl[2] - other[2] + (j < i ? 1e-9 : 0));
        });
        if (region.length < 3) return;
        const P = region.map(([x, y]) => S(x, y, pl[0] * x + pl[1] * y + pl[2]));
        for (const p of P) top = Math.max(top, p[1] - base);
        for (let m = 1; m < P.length - 1; m++) {
          pushTri(P[0], P[m], P[m + 1], roofRgb, [0, 0], [0, 0], [0, 0], 1, b.eave, seed, [0, 1, 0]);
        }
      });
    }

    // stene: vsak rob razdelimo na mestih, kjer se menja najnižja ravnina
    let along = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      const dx = q[0] - p[0], dy = q[1] - p[1];
      const len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      const ts = [0, 1];
      for (let m = 0; m < planes.length; m++) for (let n = m + 1; n < planes.length; n++) {
        const [a1, b1, c1] = planes[m], [a2, b2, c2] = planes[n];
        const f0 = (a1 - a2) * p[0] + (b1 - b2) * p[1] + (c1 - c2);
        const f1 = (a1 - a2) * q[0] + (b1 - b2) * q[1] + (c1 - c2);
        if ((f0 < 0 && f1 > 0) || (f0 > 0 && f1 < 0)) ts.push(f0 / (f0 - f1));
      }
      ts.sort((u, v) => u - v);
      const out = [dy, 0, dx]; // zunanja normala v sceni (X = vzhod, Z = jug)
      for (let k = 0; k < ts.length - 1; k++) {
        const t1 = ts[k], t2 = ts[k + 1];
        if (t2 - t1 < 1e-6) continue;
        const x1 = p[0] + dx * t1, y1 = p[1] + dy * t1, x2 = p[0] + dx * t2, y2 = p[1] + dy * t2;
        const h1 = roofHeight(planes, x1, y1), h2 = roofHeight(planes, x2, y2);
        const u1 = along + len * t1, u2 = along + len * t2;
        const A = S(x1, y1, -sink), B = S(x2, y2, -sink), C = S(x2, y2, h2), D = S(x1, y1, h1);
        pushTri(A, B, C, wallRgb, [u1, -sink], [u2, -sink], [u2, h2], 0, b.eave, seed, out);
        pushTri(A, C, D, wallRgb, [u1, -sink], [u2, h2], [u1, h1], 0, b.eave, seed, out);
      }
      along += len;
    }
    ranges.push([t0, tri - 1, bi]);
    tops[bi] = top;
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geometry.setAttribute('aWall', new THREE.Float32BufferAttribute(wall, 2));
  geometry.setAttribute('aExtra', new THREE.Float32BufferAttribute(extra, 3));
  geometry.computeVertexNormals();

  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uniforms = { uNight: { value: 0 } };
  material.onBeforeCompile = shader => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aWall;\nattribute vec3 aExtra;\nvarying vec2 vWall;\nvarying vec3 vExtra;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = aWall;\nvExtra = aExtra;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uNight;
varying vec2 vWall;
varying vec3 vExtra;
float winHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vExtra.x < 0.5) {
  // okna: mreža 3,2 m × 3 m, od 1 m nad tlemi do pod kapjo
  vec2 g = vec2(vWall.x / 3.2, (vWall.y - 0.9) / 3.0);
  vec2 cell = floor(g);
  vec2 f = fract(g);
  float win = step(0.3, f.x) * step(f.x, 0.7) * step(0.22, f.y) * step(f.y, 0.7) * step(0.0, g.y) * step(vWall.y, vExtra.y - 0.7);
  float lit = step(0.5, winHash(cell + vExtra.z * 91.7));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.40, 0.46), win * 0.6 * (1.0 - uNight));
  totalEmissiveRadiance += win * lit * uNight * vec3(1.0, 0.78, 0.42) * 1.4;
}`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'buildings';
  mesh.userData = { ranges, uniforms, tops };
  return mesh;
}

// indeks stavbe za trikotnik (binarno iskanje po razponih)
export function buildingAtFace(mesh, faceIndex) {
  const ranges = mesh.userData.ranges;
  let lo = 0, hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (faceIndex < ranges[mid][0]) hi = mid - 1;
    else if (faceIndex > ranges[mid][1]) lo = mid + 1;
    else return ranges[mid][2];
  }
  return -1;
}
