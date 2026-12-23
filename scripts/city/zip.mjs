// Minimalni bralnik ZIP (brez stiskanja ali deflate), dovolj za pakete GURS.
import { inflateRawSync } from 'node:zlib';

// vrne Map ime -> () => Buffer
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ni ZIP datoteka');
  const count = buf.readUInt16LE(eocd + 10);
  let o = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(o) !== 0x02014b50) throw new Error('pokvarjen ZIP imenik');
    const method = buf.readUInt16LE(o + 10), csize = buf.readUInt32LE(o + 20);
    const nameLen = buf.readUInt16LE(o + 28), extraLen = buf.readUInt16LE(o + 30), commentLen = buf.readUInt16LE(o + 32);
    const local = buf.readUInt32LE(o + 42);
    const name = buf.toString('utf8', o + 46, o + 46 + nameLen);
    entries.set(name, () => {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`ZIP metoda ${method} ni podprta (${name})`);
    });
    o += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// prvi vnos, katerega ime se ujema z regularnim izrazom
export function zipEntry(entries, re) {
  for (const [name, get] of entries) if (re.test(name)) return get();
  throw new Error(`v ZIP ni ${re}`);
}
