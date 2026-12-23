// Branje klasificiranih LAZ datotek (LAS 1.2–1.4, formati 0–10) z laz-perf.
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';
import { createLazPerf } from 'laz-perf';

let lazPerfPromise;
// thisProgram: Emscripten sicer vzame pot skripte, ki vsebuje »Č«, in pade na ne-ASCII znakih.
const getLazPerf = () => (lazPerfPromise ??= createLazPerf({ thisProgram: 'city' }));

export function readLasHeader(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const f = o => dv.getFloat64(o, true);
  return {
    scale: [f(131), f(139), f(147)],
    offset: [f(155), f(163), f(171)],
    min: [f(187), f(203), f(219)],
    max: [f(179), f(195), f(211)],
    // število točk: LAS 1.4 ima 64-bitno polje na 247, starejše 32-bitno na 107
    count: buf.length >= 255 && dv.getUint8(25) >= 4 ? Number(dv.getBigUint64(247, true)) || dv.getUint32(107, true) : dv.getUint32(107, true)
  };
}

export function headerOf(file) {
  // dovolj je glava (375 bajtov pri LAS 1.4); celotne datoteke (CLSS > 1 GB) ne beremo
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(375);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return readLasHeader(buf.subarray(0, n));
  } finally { closeSync(fd); }
}

// onPoint(x, y, z, cls, odboj, odbojev) za vsako točko; vrne število točk
// (odboj: zaporedna številka odboja impulza, odbojev: število odbojev impulza)
export async function forEachPoint(file, onPoint) {
  const lazPerf = await getLazPerf();
  const buf = readFileSync(file);
  const header = readLasHeader(buf);
  const filePtr = lazPerf._malloc(buf.length);
  lazPerf.HEAPU8.set(buf, filePtr);
  const laszip = new lazPerf.LASZip();
  let pointPtr = 0;
  try {
    laszip.open(filePtr, buf.length);
    const count = laszip.getCount();
    const format = laszip.getPointFormat();
    const classOffset = format >= 6 ? 16 : 15;
    const classMask = format >= 6 ? 0xff : 0x1f;
    pointPtr = lazPerf._malloc(laszip.getPointLength());
    const [sx, sy, sz] = header.scale;
    const [ox, oy, oz] = header.offset;
    let heap = lazPerf.HEAPU8.buffer;
    let view = new DataView(heap);
    for (let n = 0; n < count; n++) {
      laszip.getPoint(pointPtr);
      if (lazPerf.HEAPU8.buffer !== heap) { heap = lazPerf.HEAPU8.buffer; view = new DataView(heap); }
      const rb = view.getUint8(pointPtr + 14);
      onPoint(
        view.getInt32(pointPtr, true) * sx + ox,
        view.getInt32(pointPtr + 4, true) * sy + oy,
        view.getInt32(pointPtr + 8, true) * sz + oz,
        view.getUint8(pointPtr + classOffset) & classMask,
        format >= 6 ? rb & 0x0f : rb & 0x07,
        format >= 6 ? rb >> 4 : (rb >> 3) & 0x07
      );
    }
    return count;
  } finally {
    laszip.delete();
    if (pointPtr) lazPerf._free(pointPtr);
    lazPerf._free(filePtr);
  }
}
