// Singletraili (GPX) kot črte tik nad terenom v barvi težavnosti. Del, ki ga zakriva gozd, se vidi
// prosojno (drugi prehod brez globinskega testa), da je potek steze razviden tudi skozi krošnje.
import * as THREE from 'three';

const COLORS = { blue: 0x1f62c9, red: 0xcf2020, black: 0x161616 };

export function buildSingletrails(city, terrain, elev0) {
  const group = new THREE.Group();
  group.name = 'singletrails';
  const byColor = new Map();
  for (const t of city.trails?.lines || []) {
    if (!t.d || !COLORS[t.d]) continue;
    const pos = byColor.get(t.d) || [];
    // gostejše točke (vsaj vsakih 5 m), da črta sledi terenu
    for (let i = 1; i < t.pts.length; i++) {
      const [ax, ay] = t.pts[i - 1], [bx, by] = t.pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 5));
      for (let k = 0; k < n; k++) {
        const u0 = k / n, u1 = (k + 1) / n;
        for (const u of [u0, u1]) {
          const x = ax + (bx - ax) * u, y = ay + (by - ay) * u;
          pos.push(x, terrain.heightAt(x, y) - elev0 + 0.8, -y);
        }
      }
    }
    byColor.set(t.d, pos);
  }
  for (const [d, pos] of byColor) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const solid = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color: COLORS[d] }));
    const ghost = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color: COLORS[d], transparent: true, opacity: 0.45, depthTest: false, depthWrite: false }));
    ghost.renderOrder = 10;
    group.add(solid, ghost);
  }
  return group;
}
