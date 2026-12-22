// Branje rastra iz ortho.mjs: v vsaki 2 m celici število slikovnih točk ortofota DOF 2023 po vrstah
// (drevje, trava, sivo, prst). Brez rastra (ortho.mjs še ni bil zagnan) vrne null.
import { existsSync, readFileSync } from 'node:fs';
import { DERIVED } from './config.mjs';

const NEED = ['tree', 'grass', 'grey', 'soil'];

export function loadOrtho() {
  const jf = new URL('ortho.json', DERIVED), bf = new URL('ortho.bin', DERIVED);
  if (!existsSync(jf) || !existsSync(bf)) return null;
  const meta = JSON.parse(readFileSync(jf, 'utf8'));
  const buf = readFileSync(bf), n = meta.w * meta.h;
  if (!NEED.every(k => meta.layers.includes(k)) || buf.length !== n * meta.layers.length) {
    throw new Error('ortho.bin je v stari obliki: ponovno zaženi npm run city:ortho');
  }
  const L = Object.fromEntries(meta.layers.map((k, i) => [k, buf.subarray(i * n, (i + 1) * n)]));
  const [ax0, , , ay1] = meta.area, c = meta.cell;
  const add = (s, k) => {
    s.tree += L.tree[k]; s.grass += L.grass[k]; s.grey += L.grey[k]; s.soil += L.soil[k]; s.cap += meta.perCell;
  };
  const sum = () => ({ tree: 0, grass: 0, grey: 0, soil: 0, cap: 0 });

  // vsota celic, katerih središče je v krogu (X, Y, r); koordinate D96
  function disk(X, Y, r) {
    const s = sum();
    const i0 = Math.max(0, Math.floor((X - r - ax0) / c)), i1 = Math.min(meta.w - 1, Math.floor((X + r - ax0) / c));
    const j0 = Math.max(0, Math.floor((ay1 - Y - r) / c)), j1 = Math.min(meta.h - 1, Math.floor((ay1 - Y + r) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (Math.hypot(ax0 + (i + 0.5) * c - X, ay1 - (j + 0.5) * c - Y) <= r + c / 4) add(s, j * meta.w + i);
    }
    return s;
  }
  // vsota celic v pravokotniku [x0, x1) × (y0, y1]; koordinate D96
  function rect(x0, y0, x1, y1) {
    const s = sum();
    const i0 = Math.max(0, Math.floor((x0 - ax0) / c)), i1 = Math.min(meta.w, Math.ceil((x1 - ax0) / c));
    const j0 = Math.max(0, Math.floor((ay1 - y1) / c)), j1 = Math.min(meta.h, Math.ceil((ay1 - y0) / c));
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) add(s, j * meta.w + i);
    return s;
  }
  return { meta, disk, rect };
}

// prepoznane slikovne točke (brez senc)
export const seen = s => s.tree + s.grass + s.grey + s.soil;
