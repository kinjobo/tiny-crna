// Žičnice iz OSM: jeklenica s povesom, stebri, pri zipline-u (Olimpline) še spuščajoči se jezdec.
import * as THREE from 'three';

const STYLE = {
  zip_line: { top: 14, bottom: 8, sag: 0.03, color: '#3a3f44', pylons: 0, clear: 7.5 }, // clear: jezdec visi ~5,3 m pod jeklenico
  't-bar': { top: 6, bottom: 6, sag: 0.01, color: '#4a4f55', pylons: 80 },
  default: { top: 8, bottom: 8, sag: 0.015, color: '#4a4f55', pylons: 120 }
};

// Nizkopoligonski človek v sedečem plezalnem pasu pod škripcem: izhodišče na jeklenici, obraz proti +z.
// Mere v metrih (pred povečavo): roke držijo vrvici nad glavo, noge so v pasu iztegnjene naprej.
function makeRider() {
  const g = new THREE.Group();
  const mat = color => new THREE.MeshLambertMaterial({ color, flatShading: true });
  const M = { jacket: mat('#e4572e'), pants: mat('#2f3e5c'), skin: mat('#e9b98f'), helmet: mat('#f2c14e'), dark: mat('#26282b'), harness: mat('#1d1f22') };
  const add = (geo, m, [x, y, z]) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const up = new THREE.Vector3(0, 1, 0);
  // valj/kapsula med točkama a in b (udi, vrvici)
  const limb = (r, a, b, m, capsule = true) => {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A), len = d.length();
    const geo = capsule ? new THREE.CapsuleGeometry(r, Math.max(0.01, len - r), 2, 6) : new THREE.CylinderGeometry(r, r, len, 4);
    const o = add(geo, m, A.clone().add(Bv).multiplyScalar(0.5).toArray());
    o.quaternion.setFromUnitVectors(up, d.normalize());
    return o;
  };
  // škripec na jeklenici in vrvici do pasu
  add(new THREE.BoxGeometry(0.16, 0.2, 0.36), M.dark, [0, -0.06, 0]);
  for (const s of [-1, 1]) limb(0.022, [s * 0.02, -0.12, 0], [s * 0.09, -1.62, 0.08], M.harness, false);
  // glava s čelado in vratom
  add(new THREE.SphereGeometry(0.12, 8, 6), M.skin, [0, -1.12, 0.04]);
  add(new THREE.SphereGeometry(0.135, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), M.helmet, [0, -1.09, 0.03]);
  limb(0.05, [0, -1.22, 0.02], [0, -1.3, 0.01], M.skin);
  // trup (jakna), rahlo nagnjen nazaj, in pas
  const torso = add(new THREE.BoxGeometry(0.38, 0.5, 0.24), M.jacket, [0, -1.54, -0.02]);
  torso.rotation.x = 0.12;
  add(new THREE.BoxGeometry(0.4, 0.1, 0.27), M.harness, [0, -1.78, -0.02]);
  // roke: od ramen do vrvic nad glavo
  for (const s of [-1, 1]) {
    limb(0.055, [s * 0.22, -1.34, 0], [s * 0.27, -1.08, 0.1], M.jacket);
    limb(0.05, [s * 0.27, -1.08, 0.1], [s * 0.08, -0.86, 0.08], M.jacket);
    add(new THREE.SphereGeometry(0.05, 6, 4), M.dark, [s * 0.075, -0.83, 0.08]);
  }
  // noge: stegna naprej v pasu, golenice navzdol, čevlji
  for (const s of [-1, 1]) {
    limb(0.075, [s * 0.11, -1.82, 0], [s * 0.12, -1.86, 0.44], M.pants);
    limb(0.065, [s * 0.12, -1.86, 0.44], [s * 0.12, -2.2, 0.55], M.pants);
    add(new THREE.BoxGeometry(0.11, 0.08, 0.24), M.dark, [s * 0.12, -2.24, 0.62]);
  }
  return g;
}

export function buildAerialways(city, terrain, elev0) {
  const group = new THREE.Group();
  group.name = 'aerialways';
  const riders = [], labels = [];
  const poleMat = new THREE.MeshLambertMaterial({ color: '#6d7278' });

  for (const a of city.osm.aerialways || []) {
    if (a.pts.length < 2) continue;
    const st = STYLE[a.k] || STYLE.default;
    let [p0, p1] = [a.pts[0], a.pts.at(-1)];
    const h = ([x, y]) => terrain.heightAt(x, y) - elev0;
    // zipline teče navzdol: začetek je višja točka
    if (a.k === 'zip_line' && h(p1) > h(p0)) [p0, p1] = [p1, p0];
    const A = new THREE.Vector3(p0[0], h(p0) + st.top, -p0[1]);
    const B = new THREE.Vector3(p1[0], h(p1) + st.bottom, -p1[1]);
    const span = Math.hypot(B.x - A.x, B.z - A.z);
    const sagMax = span * st.sag;
    const N = 96;
    const cable = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const p = new THREE.Vector3().lerpVectors(A, B, t);
      p.y -= 4 * sagMax * t * (1 - t); // parabolični poves
      // jeklenica naj ne seka terena
      const ground = terrain.heightAt(p.x, -p.z) - elev0;
      const clear = st.clear || 3;
      if (p.y < ground + clear) p.y = ground + clear;
      cable.push(p);
    }
    // jeklenica kot tanka cev (rahlo pretirana debelina, da je vidna tudi od daleč)
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cable), N * 2, 0.45, 5, false), new THREE.MeshLambertMaterial({ color: st.color }));
    tube.castShadow = true;
    group.add(tube);

    // stebri: na koncih in vmes
    const pylonAt = (p, height) => {
      const geo = new THREE.CylinderGeometry(0.25, 0.35, height, 6);
      const m = new THREE.Mesh(geo, poleMat);
      const ground = terrain.heightAt(p.x, -p.z) - elev0;
      m.position.set(p.x, ground + height / 2, p.z);
      m.castShadow = true;
      group.add(m);
    };
    pylonAt(cable[0], st.top + 1);
    pylonAt(cable[N], st.bottom + 1);
    if (st.pylons) {
      const n = Math.floor(span / st.pylons);
      for (let k = 1; k <= n; k++) {
        const p = cable[Math.round((k / (n + 1)) * N)];
        pylonAt(p, p.y - (terrain.heightAt(p.x, -p.z) - elev0) + 0.5);
      }
    }

    if (a.k === 'zip_line') {
      // jezdec v sedečem pasu, obrnjen v smer vožnje; spuščanje traja ~70 s, nato premor
      const rider = makeRider();
      rider.scale.setScalar(2.2); // »tiny« merilo: drugače ga od daleč ne vidimo
      rider.rotation.order = 'YXZ'; // najprej nihanje okoli prečne osi, nato smer vožnje
      rider.rotation.y = Math.atan2(B.x - A.x, B.z - A.z);
      rider.visible = false;
      group.add(rider);
      riders.push({ rider, cable, length: span, duration: 70, period: 120, offset: (a.n || '').length * 7 });
    }
    if (a.n || a.k === 'zip_line') {
      labels.push({ text: a.n ? `${a.n}${a.k === 'zip_line' ? ' (zipline)' : ''}` : 'Zipline', pos: cable[0].clone().add(new THREE.Vector3(0, 6, 0)), cls: 'poi', icon: '🪂', priority: 55, maxDist: 4000 });
    } else if (a.k === 't-bar' || a.k === 'chair_lift' || a.k === 'drag_lift') {
      labels.push({ text: 'Smučišče (vlečnica)', pos: cable[0].clone().add(new THREE.Vector3(0, 6, 0)), cls: 'poi', icon: '⛷', priority: 45, maxDist: 2500 });
    }
  }

  const tmp = new THREE.Vector3();
  group.userData = {
    labels,
    // čas animacije (s) -> položaj jezdecev; ponoči ne vozijo
    update(seconds, isDay) {
      for (const r of riders) {
        const phase = (seconds + r.offset) % r.period;
        const active = isDay && phase < r.duration;
        r.rider.visible = active;
        if (!active) continue;
        // pospešek na začetku, enakomerno, zaviranje na koncu
        const u = phase / r.duration;
        const s = (u < 0.1 ? 5 * u * u : u > 0.9 ? 0.9 - 5 * (1 - u) * (1 - u) : u - 0.05) / 0.9;
        const f = Math.min(r.cable.length - 1.001, s * (r.cable.length - 1));
        const i = Math.floor(f);
        tmp.lerpVectors(r.cable[i], r.cable[i + 1], f - i);
        r.rider.position.copy(tmp);
        // nihanje: ob pospeševanju zaostaja (nazaj), ob zaviranju zaniha naprej, vmes rahlo guganje
        const lean = u < 0.1 ? 0.22 * (1 - u / 0.1) : u > 0.9 ? -0.35 * Math.sin(Math.min(1, (u - 0.9) / 0.07) * Math.PI / 2) : 0;
        r.rider.rotation.x = lean + 0.05 * Math.sin(phase * 1.9);
      }
    }
  };
  return group;
}
