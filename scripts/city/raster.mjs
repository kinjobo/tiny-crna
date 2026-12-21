// Rastrska orodja za cevovod: zapolnjevanje lukenj, glajenje, vzorčenje.

// Zapolni NaN celice: piramida povprečij (vsak nivo 2× grobši), nato od grobega k finemu.
export function fillHoles(data, w, h) {
  const levels = [{ data, w, h }];
  while (levels.at(-1).w > 2 || levels.at(-1).h > 2) {
    const prev = levels.at(-1);
    const nw = Math.ceil(prev.w / 2), nh = Math.ceil(prev.h / 2);
    const next = new Float32Array(nw * nh).fill(NaN);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let sum = 0, n = 0;
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const sx = 2 * x + dx, sy = 2 * y + dy;
          if (sx < prev.w && sy < prev.h) {
            const v = prev.data[sy * prev.w + sx];
            if (!Number.isNaN(v)) { sum += v; n++; }
          }
        }
        if (n) next[y * nw + x] = sum / n;
      }
    }
    levels.push({ data: next, w: nw, h: nh });
  }
  // najbolj grob nivo: preostale luknje zapolnimo s povprečjem veljavnih celic, da nič NaN ne zdrsne navzdol
  const top = levels.at(-1);
  let sum = 0, n = 0;
  for (const v of top.data) if (!Number.isNaN(v)) { sum += v; n++; }
  for (let i = 0; i < top.data.length; i++) if (Number.isNaN(top.data[i])) top.data[i] = n ? sum / n : 0;
  for (let l = levels.length - 2; l >= 0; l--) {
    const fine = levels[l], coarse = levels[l + 1];
    for (let y = 0; y < fine.h; y++) {
      for (let x = 0; x < fine.w; x++) {
        const i = y * fine.w + x;
        if (Number.isNaN(fine.data[i])) {
          // bilinearno iz grobega nivoja
          const cx = Math.min(coarse.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
          const cy = Math.min(coarse.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
          fine.data[i] = sampleBilinear(coarse.data, coarse.w, coarse.h, cx, cy);
        }
      }
    }
  }
  return data;
}

export function sampleBilinear(data, w, h, x, y) {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(x))), y0 = Math.max(0, Math.min(h - 1, Math.floor(y)));
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const a = data[y0 * w + x0], b = data[y0 * w + x1], c = data[y1 * w + x0], d = data[y1 * w + x1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

// Ločljiv Gaussov filter (sigma v celicah)
export function gaussian(data, w, h, sigma) {
  const r = Math.ceil(sigma * 2.5);
  const k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += data[y * w + Math.min(w - 1, Math.max(0, x + i))] * k[i + r];
    tmp[y * w + x] = s;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x] * k[i + r];
    out[y * w + x] = s;
  }
  return out;
}

// Zmanjšanje z povprečenjem (faktor f)
export function downsample(data, w, h, f) {
  const nw = Math.floor(w / f), nh = Math.floor(h / f);
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    let s = 0;
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += data[(y * f + dy) * w + x * f + dx];
    out[y * nw + x] = s / (f * f);
  }
  return { data: out, w: nw, h: nh };
}
