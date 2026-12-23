// Stadioni (city.stadiums, mere iz corrections.mjs): na teren položena površina s teksturo (tartanska steza s
// progami, trava v pasovih, črte nogometnega igrišča), gola z mrežo, tribune in klopi.
// Sistem stadiona: u vzdolž daljše osi, v počez, izhodišče v središču; ang je smer osi u (od vzhoda proti severu).
import * as THREE from 'three';

const TARTAN = '#cf735c', LINE = '#f4f1ea', GRASS = ['#86c069', '#90ca73'];
const PX = 2048; // širina teksture površine v slikovnih točkah (~8 cm na točko pri 170 m)

// pot stadionske oblike (ravnini dolžine 2·half, polkrožna zavoja s polmerom r) v metrih sistema stadiona
function stadiumPath(ctx, half, r) {
  ctx.beginPath();
  ctx.moveTo(-half, -r);
  ctx.lineTo(half, -r);
  ctx.arc(half, 0, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(-half, r);
  ctx.arc(-half, 0, r, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath();
}

function surfaceTexture(s, U, V) {
  const W = PX, H = Math.round(PX * V / U), k = W / (2 * U);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  // risanje v metrih: u desno, v gor
  ctx.setTransform(k, 0, 0, -k, W / 2, H / 2);
  const t = s.track;
  if (t) {
    ctx.fillStyle = TARTAN;
    stadiumPath(ctx, t.half, t.r);
    ctx.fill();
    // črte prog: notranji rob (robnik) in meje prog do zunanjega roba
    const rin = t.r - t.lanes * t.lane - 0.2;
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 0.1;
    for (let i = 0; i <= t.lanes; i++) { stadiumPath(ctx, t.half, rin + i * t.lane); ctx.stroke(); }
  }
  // trava v pasovih (košnja)
  const [gl, gw] = s.grass, band = 5;
  for (let u = -gl / 2, i = 0; u < gl / 2; u += band, i++) {
    ctx.fillStyle = GRASS[i % 2];
    ctx.fillRect(u, -gw / 2, Math.min(band, gl / 2 - u), gw);
  }
  // nogometno igrišče
  const [L, B] = s.pitch, h = L / 2;
  ctx.strokeStyle = LINE;
  ctx.fillStyle = LINE;
  ctx.lineWidth = 0.12;
  const circle = (x, y, r, a0 = 0, a1 = Math.PI * 2) => { ctx.beginPath(); ctx.arc(x, y, r, a0, a1); ctx.stroke(); };
  const spot = (x, y) => { ctx.beginPath(); ctx.arc(x, y, 0.2, 0, Math.PI * 2); ctx.fill(); };
  ctx.strokeRect(-h, -B / 2, L, B);
  ctx.beginPath(); ctx.moveTo(0, -B / 2); ctx.lineTo(0, B / 2); ctx.stroke();
  circle(0, 0, 9.15);
  spot(0, 0);
  const arcA = Math.acos(5.5 / 9.15); // del kroga okoli bele točke zunaj kazenskega prostora
  for (const sg of [-1, 1]) {
    ctx.strokeRect(Math.min(sg * h, sg * (h - 16.5)), -20.16, 16.5, 40.32); // kazenski prostor
    ctx.strokeRect(Math.min(sg * h, sg * (h - 5.5)), -9.16, 5.5, 18.32); // vratarjev prostor
    spot(sg * (h - 11), 0);
    if (sg > 0) circle(h - 11, 0, 9.15, Math.PI - arcA, Math.PI + arcA);
    else circle(-h + 11, 0, 9.15, -arcA, arcA);
    for (const sv of [-1, 1]) {
      const a = sg > 0 ? (sv > 0 ? [Math.PI, Math.PI * 1.5] : [Math.PI / 2, Math.PI]) : (sv > 0 ? [Math.PI * 1.5, Math.PI * 2] : [0, Math.PI / 2]);
      circle(sg * h, sv * B / 2, 1, a[0], a[1]); // kotni loki
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function buildStadiums(city, terrain, elev0) {
  const group = new THREE.Group();
  group.name = 'stadiums';
  const concrete = new THREE.MeshLambertMaterial({ color: '#bdb8ae' });
  const seat = new THREE.MeshLambertMaterial({ color: '#5f7f9f' });
  const roofMat = new THREE.MeshLambertMaterial({ color: '#c4c8ca', side: THREE.DoubleSide });
  const steel = new THREE.MeshLambertMaterial({ color: '#8d9296' });
  const white = new THREE.MeshLambertMaterial({ color: '#f2f2ee' });
  const net = new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });

  for (const s of city.stadiums || []) {
    const [cx, cy] = s.c, ca = Math.cos(s.ang), sa = Math.sin(s.ang);
    const toLocal = (u, v) => [cx + u * ca - v * sa, cy + u * sa + v * ca];
    const ground = (u, v) => { const [x, y] = toLocal(u, v); return terrain.heightAt(x, y) - elev0; };
    // objekti v sistemu stadiona: skupina zasukana za ang, otroci na (u, višina, -v)
    const frame = new THREE.Group();
    frame.position.set(cx, 0, -cy);
    frame.rotation.y = s.ang;
    group.add(frame);
    const box = (mat, u0, u1, v0, v1, z0, z1) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(u1 - u0, z1 - z0, Math.abs(v1 - v0)), mat);
      m.position.set((u0 + u1) / 2, (z0 + z1) / 2, -(v0 + v1) / 2);
      m.castShadow = true; m.receiveShadow = true;
      frame.add(m);
      return m;
    };

    // površina: mreža 2 m čez stezo, položena na teren, zunaj steze prosojna
    const t = s.track;
    const U = (t ? t.half + t.r : s.grass[0] / 2) + 0.5, V = (t ? t.r : s.grass[1] / 2) + 0.5;
    const nu = Math.ceil(2 * U / 2), nv = Math.ceil(2 * V / 2);
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = -U + 2 * U * i / nu, v = -V + 2 * V * j / nv;
      pos.push(u, ground(u, v) + 0.15, -v); // nad teren: mreža 2 m se ne ujema s trikotniki terena
      uv.push(i / nu, j / nv);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const surf = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
      map: surfaceTexture(s, U, V), alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    surf.receiveShadow = true;
    frame.add(surf);

    // gola (7,32 × 2,44 m) z mrežo globine 1,8 m za črto
    const h = s.pitch[0] / 2, gw = 7.32 / 2, gh = 2.44, depth = 1.8, p = 0.06;
    for (const sg of [-1, 1]) {
      const z = ground(sg * h, 0) + 0.15, ub = sg * (h + depth);
      for (const sv of [-1, 1]) box(white, sg * h - p, sg * h + p, sv * gw - p, sv * gw + p, z, z + gh);
      box(white, sg * h - p, sg * h + p, -gw - p, gw + p, z + gh - p, z + gh + p);
      const [ua, ub2] = sg > 0 ? [h, ub] : [ub, -h];
      box(net, ua, ub2, gw - 0.01, gw + 0.01, z, z + gh).castShadow = false; // stranski mreži
      box(net, ua, ub2, -gw - 0.01, -gw + 0.01, z, z + gh).castShadow = false;
      box(net, ub - 0.01, ub + 0.01, -gw, gw, z, z + gh).castShadow = false; // zadnja mreža
      box(net, ua, ub2, -gw, gw, z + gh - 0.01, z + gh + 0.01).castShadow = false; // strop
    }

    // tribune in klopi
    for (const st of s.stands || []) {
      const dir = Math.sign(st.v1 - st.v0) || 1; // od igrišča navzven
      let z = Infinity;
      for (const [u, v] of [[st.u0, st.v0], [st.u1, st.v0], [st.u0, st.v1], [st.u1, st.v1]]) z = Math.min(z, ground(u, v));
      const D = Math.abs(st.v1 - st.v0);
      if (st.k === 'bench') {
        const step = D / st.rows;
        for (let i = 0; i < st.rows; i++) {
          const v = st.v0 + dir * (i + 0.5) * step, lift = i * 0.3;
          if (lift) box(concrete, st.u0, st.u1, v - dir * step / 2, v + dir * step / 2, z, z + lift);
          box(white, st.u0, st.u1, v - 0.2, v + 0.2, z + lift + 0.38, z + lift + 0.45); // sedalo
          box(white, st.u0, st.u1, v + dir * 0.18, v + dir * 0.22, z + lift + 0.45, z + lift + 0.8); // naslon
        }
        continue;
      }
      // stopničaste vrste (betonski bloki do zadnjega roba) s sedeži, zadaj prehod
      const rowD = D / (st.rows + 0.6), rise = 0.42, first = 0.5;
      for (let i = 0; i < st.rows; i++) {
        const va = st.v0 + dir * i * rowD, top = z + first + i * rise;
        box(concrete, st.u0, st.u1, va, st.v1, z, top);
        box(seat, st.u0 + 0.3, st.u1 - 0.3, va + dir * 0.25, va + dir * 0.65, top, top + 0.42);
      }
      if (st.roof > 0) {
        const back = z + st.roof, front = back - 0.9, vf = st.v0 - dir * 0.6;
        box(concrete, st.u0, st.u1, st.v1 - dir * 0.25, st.v1, z, back); // zadnja stena
        for (const u of [st.u0, st.u1]) box(concrete, u - 0.12, u + 0.12, st.v0, st.v1, z, back - 0.3); // stranski steni
        const len = Math.hypot(D + 0.6, back - front);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(st.u1 - st.u0 + 0.6, 0.12, len), roofMat);
        roof.position.set((st.u0 + st.u1) / 2, (back + front) / 2 + 0.06, -(st.v1 + vf) / 2);
        roof.rotation.x = dir * Math.atan2(back - front, D + 0.6);
        roof.castShadow = true; roof.receiveShadow = true;
        frame.add(roof);
        // stebri spredaj na ~5 m
        const n = Math.max(2, Math.round((st.u1 - st.u0) / 5) + 1);
        for (let i = 0; i < n; i++) {
          const u = st.u0 + 0.3 + (st.u1 - st.u0 - 0.6) * i / (n - 1);
          box(steel, u - 0.1, u + 0.1, vf - 0.1, vf + 0.1, z, front);
        }
      }
    }
  }
  return group;
}
