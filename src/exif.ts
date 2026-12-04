import devices from "./devices.json";

type Tag = [string, string, string, unknown]; // [ifd, tagHex, typeName, value]
const TNO: Record<string, number> = {
  BYTE: 1, ASCII: 2, SHORT: 3, LONG: 4, RATIONAL: 5, UNDEF: 7, SLONG: 9, SRATIONAL: 10,
};
const TSIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

function encodeValue(typ: number, val: unknown): Uint8Array {
  if (typ === 2) return asciiBytes(String(val) + "\0");
  if (typ === 5 || typ === 10) {
    const arr = val as number[];
    const out = new Uint8Array(arr.length * 4);
    let o = 0;
    for (const n of arr) {
      new DataView(out.buffer).setInt32(o, n, false);
      o += 4;
    }
    return out;
  }
  if (typ === 7) {
    const hex = String(val);
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }
  const arr = Array.isArray(val) ? (val as number[]) : [Number(val)];
  const out = new Uint8Array(arr.length * TSIZE[typ]);
  const dv = new DataView(out.buffer);
  arr.forEach((n, i) => {
    const off = i * TSIZE[typ];
    if (typ === 9) dv.setInt32(off, n, false);
    else if (TSIZE[typ] === 4) dv.setUint32(off, n, false);
    else if (TSIZE[typ] === 2) dv.setUint16(off, n, false);
    else dv.setUint8(off, n);
  });
  return out;
}

export function asciiBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

const POOL = devices as unknown as Record<string, Tag[]>;
const NAMES = Object.keys(POOL);

function pickDevice(force?: string): { name: string; tags: Tag[] } {
  const name = force && POOL[force] ? force : NAMES[Math.floor(Math.random() * NAMES.length)];
  return { name, tags: POOL[name] };
}

function ts(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}:${p(d.getUTCMonth() + 1)}:${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

/** Build an APP1 Exif payload that mirrors the recovered tag set/order. */
export function buildExif(width: number, height: number, device?: string): Uint8Array {
  const { tags } = pickDevice(device);
  const dt = ts();
  const sub = String(Math.floor(Math.random() * 1e6)).padStart(6, "0");

  const rewrite = (list: Tag[], ifd: string) =>
    list
      .filter((t) => t[0] === ifd)
      .map((t) => {
        const tag = parseInt(t[1], 16);
        let val = t[3];
        if (tag === 0x132 || tag === 0x9003 || tag === 0x9004) val = dt;
        else if (tag === 0x9290 || tag === 0x9291 || tag === 0x9292) val = sub;
        else if (tag === 0xa002) val = [width];
        else if (tag === 0xa003) val = [height];
        return { tag, typ: TNO[t[2]] ?? TNO.UNDEF, val };
      });

  const i0 = rewrite(tags, "IFD0").filter((e) => e.tag !== 0x8769);
  i0.push({ tag: 0x8769, typ: TNO.LONG, val: [0] });
  const ie = rewrite(tags, "Exif");
  const all = [...i0, ...ie];

  const size = (e: { typ: number; val: unknown }) => {
    const t = e.typ;
    if (t === 2) return asciiBytes(String(e.val) + "\0").length;
    if (t === 5 || t === 10) return ((e.val as number[]).length / 2) * 8;
    if (t === 7) return String(e.val).length / 2;
    return (Array.isArray(e.val) ? (e.val as number[]).length : 1) * TSIZE[t];
  };
  const count = (e: { typ: number; val: unknown }) => {
    const t = e.typ;
    if (t === 2) return asciiBytes(String(e.val) + "\0").length;
    if (t === 5 || t === 10) return (e.val as number[]).length / 2;
    if (t === 7) return String(e.val).length / 2;
    return Array.isArray(e.val) ? (e.val as number[]).length : 1;
  };

  const ifd0Off = 8;
  const ifd0Len = 2 + 12 * i0.length + 4;
  const exifOff = ifd0Off + ifd0Len;
  let cursor = exifOff + 2 + 12 * ie.length + 4;
  const overflow = new Map<object, number>();
  for (const e of all) {
    if (size(e) > 4) {
      overflow.set(e, cursor);
      cursor += size(e) + (size(e) & 1);
    }
  }
  const total = cursor;
  const buf = new Uint8Array(6 + total);
  buf.set(asciiBytes("Exif\0\0"), 0);
  const tiff = buf.subarray(6);
  const dv = new DataView(tiff.buffer, tiff.byteOffset);
  tiff[0] = 0x4d; tiff[1] = 0x4d; dv.setUint16(2, 42, false); dv.setUint32(4, 8, false);

  const writeIfd = (entries: typeof i0, off: number) => {
    dv.setUint16(off, entries.length, false);
    entries.forEach((e, i) => {
      const p = off + 2 + i * 12;
      dv.setUint16(p, e.tag, false);
      dv.setUint16(p + 2, e.typ, false);
      dv.setUint32(p + 4, count(e), false);
      if (e.tag === 0x8769) dv.setUint32(p + 8, exifOff, false);
      else if (size(e) > 4) dv.setUint32(p + 8, overflow.get(e)!, false);
      else tiff.set(encodeValue(e.typ, e.val), p + 8);
    });
    dv.setUint32(off + 2 + entries.length * 12, 0, false);
  };
  writeIfd(i0, ifd0Off);
  writeIfd(ie, exifOff);
  for (const e of all) {
    const off = overflow.get(e);
    if (off) tiff.set(encodeValue(e.typ, e.val), off);
  }
  return buf;
}

/** Insert the APP1 segment directly after APP0/JFIF inside an existing JPEG. */
export function injectExif(jpeg: Uint8Array, width: number, height: number, device?: string): Uint8Array {
  const app1 = buildExif(width, height, device);
  let i = 2;
  let insertAt = 2;
  while (i < jpeg.length - 1) {
    if (jpeg[i] !== 0xff) break;
    const m = jpeg[i + 1];
    if (m === 0xd8 || m === 0xd9) { i += 2; continue; }
    const len = (jpeg[i + 2] << 8) | jpeg[i + 3];
    if (m === 0xe0) insertAt = i + 2 + len;
    else if (m !== 0xe1) break;
    i += 2 + len;
  }
  const out = new Uint8Array(jpeg.length + app1.length + 4);
  out.set(jpeg.subarray(0, insertAt), 0);
  const seg = insertAt;
  out[seg] = 0xff; out[seg + 1] = 0xe1;
  const l = app1.length + 2;
  out[seg + 2] = (l >> 8) & 0xff; out[seg + 3] = l & 0xff;
  out.set(app1, seg + 4);
  out.set(jpeg.subarray(insertAt), seg + 4 + app1.length);
  return out;
}

export { NAMES as DEVICE_NAMES };
