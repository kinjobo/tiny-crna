// Žičnice iz OSM: jeklenica s povesom, stebri, pri zipline-u (Olimpline) še spuščajoči se jezdec.
import * as THREE from 'three';

const STYLE = {
  zip_line: { top: 14, bottom: 8, sag: 0.03, color: '#3a3f44', pylons: 0, clear: 7.5 }, // clear: jezdec visi ~5,3 m pod jeklenico
  't-bar': { top: 6, bottom: 6, sag: 0.01, color: '#4a4f55', pylons: 80 },
  default: { top: 8, bottom: 8, sag: 0.015, color: '#4a4f55', pylons: 120 }
};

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
      // jezdec: telo in čelada, spuščanje traja ~70 s, nato premor
      const rider = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.9, 3, 6), new THREE.MeshLambertMaterial({ color: '#e4572e' }));
      body.position.y = -1.6;
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshLambertMaterial({ color: '#f2c14e' }));
      helmet.position.y = -0.85;
      rider.add(body, helmet);
      rider.scale.setScalar(2.2); // »tiny« merilo: drugače ga od daleč ne vidimo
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
      }
    }
  };
  return group;
}
