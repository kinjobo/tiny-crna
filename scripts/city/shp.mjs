// Minimalni bralnik ESRI Shapefile (točke, poligoni) in DBF (UTF-8) iz pomnilnika.

export function readShp(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = [];
  let o = 100;
  while (o < b.length) {
    const len = dv.getInt32(o + 4, false) * 2;
    const r = o + 8, type = dv.getInt32(r, true);
    if (type === 0) out.push(null);
    else if (type === 1 || type === 11 || type === 21) out.push({ type: 'point', xy: [dv.getFloat64(r + 4, true), dv.getFloat64(r + 12, true)] });
    else if (type === 5 || type === 15 || type === 25) {
      const nParts = dv.getInt32(r + 36, true), nPts = dv.getInt32(r + 40, true);
      const parts = [];
      for (let i = 0; i < nParts; i++) parts.push(dv.getInt32(r + 44 + i * 4, true));
      const p0 = r + 44 + nParts * 4, rings = [];
      for (let i = 0; i < nParts; i++) {
        const s = parts[i], e = i + 1 < nParts ? parts[i + 1] : nPts, ring = [];
        for (let k = s; k < e; k++) ring.push([dv.getFloat64(p0 + k * 16, true), dv.getFloat64(p0 + k * 16 + 8, true)]);
        rings.push(ring);
      }
      out.push({ type: 'polygon', rings });
    } else throw new Error(`shp: tip ${type} ni podprt`);
    o = r + len;
  }
  return out;
}

export function readDbf(b) {
  const n = b.readUInt32LE(4), hlen = b.readUInt16LE(8), rlen = b.readUInt16LE(10);
  const fields = [];
  for (let o = 32; b[o] !== 0x0d; o += 32) {
    fields.push({ name: b.toString('latin1', o, o + 11).replace(/\0.*$/, ''), type: String.fromCharCode(b[o + 11]), len: b[o + 16] });
  }
  const rows = [];
  for (let i = 0; i < n; i++) {
    let o = hlen + i * rlen + 1;
    const row = {};
    for (const f of fields) {
      const s = b.toString('utf8', o, o + f.len).trim();
      row[f.name] = f.type === 'N' || f.type === 'F' ? (s === '' ? null : Number(s)) : s;
      o += f.len;
    }
    rows.push(row);
  }
  return rows;
}
