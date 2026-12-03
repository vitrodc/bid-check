/* Minimal ZIP reader for Office files (.docx, .xlsx, .pptx). Reads the central
   directory and inflates single entries with the browser's DecompressionStream, so no
   library is needed. Handles stored and deflated entries; ZIP64 is not needed for
   Office documents of the size presales keeps. */

const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);

export function listEntries(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (u32(v, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = u16(v, eocd + 10);
  let p = u32(v, eocd + 16);
  const dec = new TextDecoder();
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (u32(v, p) !== 0x02014b50) throw new Error("bad central directory");
    const method = u16(v, p + 10);
    const csize = u32(v, p + 20);
    const nameLen = u16(v, p + 28);
    const extraLen = u16(v, p + 30);
    const commentLen = u16(v, p + 32);
    const local = u32(v, p + 42);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.set(name, { method, csize, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { bytes, view: v, entries };
}

export async function readEntry(zip, name) {
  const e = zip.entries.get(name);
  if (!e) return null;
  const { bytes, view } = zip;
  if (u32(view, e.local) !== 0x04034b50) throw new Error("bad local header");
  const start = e.local + 30 + u16(view, e.local + 26) + u16(view, e.local + 28);
  const data = bytes.subarray(start, start + e.csize);
  if (e.method === 0) return data;
  if (e.method !== 8) throw new Error("unsupported zip method " + e.method);
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readText(zip, name) {
  const b = await readEntry(zip, name);
  return b ? new TextDecoder().decode(b) : null;
}
