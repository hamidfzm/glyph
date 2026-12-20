import { brotliCompressSync } from "node:zlib";

const TAG_ESCAPE = 0x3f;
const COMPOSITE_FLAG_ARGS_ARE_WORDS = 0x0001;
const COMPOSITE_FLAG_SCALE = 0x0008;
const COMPOSITE_FLAG_MORE = 0x0020;
const COMPOSITE_FLAG_XY_SCALE = 0x0040;
const COMPOSITE_FLAG_2X2 = 0x0080;
const COMPOSITE_FLAG_INSTRUCTIONS = 0x0100;

class Writer {
  bytes: number[] = [];
  u8 = (v: number) => this.bytes.push(v & 0xff);
  u16 = (v: number) => this.bytes.push((v >> 8) & 0xff, v & 0xff);
  u32 = (v: number) => {
    this.u16(v >>> 16);
    this.u16(v & 0xffff);
  };
  u255 = (v: number) => {
    if (v >= 253) {
      this.u8(253);
      this.u16(v);
    } else this.u8(v);
  };
  base128 = (v: number) => {
    const groups = [v & 0x7f];
    for (let rest = Math.floor(v / 128); rest > 0; rest = Math.floor(rest / 128)) {
      groups.unshift((rest & 0x7f) | 0x80);
    }
    this.bytes.push(...groups);
  };
  raw = (data: ArrayLike<number>) => {
    for (let i = 0; i < data.length; i++) this.bytes.push(data[i]);
  };
}

interface SfntTable {
  tag: string;
  data: Uint8Array;
}

function sfntTables(ttf: Uint8Array): SfntTable[] {
  const view = new DataView(ttf.buffer, ttf.byteOffset, ttf.byteLength);
  return Array.from({ length: view.getUint16(4) }, (_, i) => {
    const record = 12 + 16 * i;
    const offset = view.getUint32(record + 8);
    return {
      tag: String.fromCharCode(...ttf.subarray(record, record + 4)),
      data: ttf.subarray(offset, offset + view.getUint32(record + 12)),
    };
  });
}

/** The WOFF2 glyf transform of a TrueType glyf table, every point in the four-byte triplet form and every bounding box explicit. */
function transformGlyf(glyf: Uint8Array, loca: number[], indexFormat: number): Uint8Array {
  const view = new DataView(glyf.buffer, glyf.byteOffset, glyf.byteLength);
  const numGlyphs = loca.length - 1;
  const [nContours, nPoints, flags, glyphs, composites, bboxes, instructions] = Array.from(
    { length: 7 },
    () => new Writer(),
  );
  const bboxBitmap = new Uint8Array(((numGlyphs + 31) >> 5) << 2);
  for (let id = 0; id < numGlyphs; id++) {
    const start = loca[id];
    if (loca[id + 1] === start) {
      nContours.u16(0);
      continue;
    }
    const contours = view.getInt16(start);
    nContours.u16(contours);
    bboxBitmap[id >> 3] |= 0x80 >> (id & 7);
    bboxes.raw(glyf.subarray(start + 2, start + 10));
    let at = start + 10;
    if (contours < 0) {
      const from = at;
      let flag: number;
      let hinted = false;
      do {
        flag = view.getUint16(at);
        at += 4 + (flag & COMPOSITE_FLAG_ARGS_ARE_WORDS ? 4 : 2);
        if (flag & COMPOSITE_FLAG_SCALE) at += 2;
        else if (flag & COMPOSITE_FLAG_XY_SCALE) at += 4;
        else if (flag & COMPOSITE_FLAG_2X2) at += 8;
        hinted ||= (flag & COMPOSITE_FLAG_INSTRUCTIONS) !== 0;
      } while (flag & COMPOSITE_FLAG_MORE);
      composites.raw(glyf.subarray(from, at));
      if (hinted) {
        const length = view.getUint16(at);
        glyphs.u255(length);
        instructions.raw(glyf.subarray(at + 2, at + 2 + length));
      }
      continue;
    }
    let last = -1;
    for (let c = 0; c < contours; c++) {
      const end = view.getUint16(at + 2 * c);
      nPoints.u255(end - last);
      last = end;
    }
    at += 2 * contours;
    const points = last + 1;
    const programLength = view.getUint16(at);
    const program = glyf.subarray(at + 2, at + 2 + programLength);
    at += 2 + programLength;
    const pointFlags: number[] = [];
    while (pointFlags.length < points) {
      const flag = glyf[at++];
      pointFlags.push(flag);
      if (flag & 0x08) for (let r = glyf[at++]; r > 0; r--) pointFlags.push(flag);
    }
    const deltas = (short: number, same: number) =>
      pointFlags.map((flag) => {
        if (flag & short) return flag & same ? glyf[at++] : -glyf[at++];
        if (flag & same) return 0;
        const value = view.getInt16(at);
        at += 2;
        return value;
      });
    const dxs = deltas(0x02, 0x10);
    const dys = deltas(0x04, 0x20);
    pointFlags.forEach((flag, p) => {
      flags.u8((flag & 0x01 ? 0 : 0x80) | (124 + (dxs[p] >= 0 ? 1 : 0) + (dys[p] >= 0 ? 2 : 0)));
      glyphs.u16(Math.abs(dxs[p]));
      glyphs.u16(Math.abs(dys[p]));
    });
    glyphs.u255(programLength);
    instructions.raw(program);
  }
  const bboxStream = [...bboxBitmap, ...bboxes.bytes];
  const out = new Writer();
  out.u16(0);
  out.u16(0);
  out.u16(numGlyphs);
  out.u16(indexFormat);
  const streams = [nContours.bytes, nPoints.bytes, flags.bytes, glyphs.bytes, composites.bytes];
  for (const s of [...streams, bboxStream, instructions.bytes]) out.u32(s.length);
  for (const s of [...streams, bboxStream, instructions.bytes]) out.raw(s);
  return new Uint8Array(out.bytes);
}

/** A TrueType font as a WOFF2 file with its glyf and loca tables transformed, as a browser font or D2 embeds one. */
export function ttfToWoff2(ttf: Uint8Array): Uint8Array {
  const tables = sfntTables(ttf);
  const table = (tag: string) => tables.find((t) => t.tag === tag)!.data;
  const head = table("head");
  const indexFormat = new DataView(head.buffer, head.byteOffset).getInt16(50);
  const numGlyphs = new DataView(table("maxp").buffer, table("maxp").byteOffset).getUint16(4);
  const locaBytes = table("loca");
  const locaView = new DataView(locaBytes.buffer, locaBytes.byteOffset, locaBytes.byteLength);
  const loca = Array.from({ length: numGlyphs + 1 }, (_, i) =>
    indexFormat ? locaView.getUint32(4 * i) : 2 * locaView.getUint16(2 * i),
  );
  const glyf = transformGlyf(table("glyf"), loca, indexFormat);
  // The transformed loca must follow glyf.
  const order = tables.filter((t) => t.tag !== "loca");
  order.splice(
    order.findIndex((t) => t.tag === "glyf") + 1,
    0,
    tables.find((t) => t.tag === "loca")!,
  );

  const directory = new Writer();
  const stream = new Writer();
  for (const t of order) {
    directory.u8(TAG_ESCAPE); // version 0: glyf and loca transformed, the rest as is
    directory.raw(new TextEncoder().encode(t.tag));
    directory.base128(t.data.length);
    if (t.tag === "glyf") {
      directory.base128(glyf.length);
      stream.raw(glyf);
    } else if (t.tag === "loca") {
      directory.base128(0);
    } else {
      stream.raw(t.data);
    }
  }
  const compressed = brotliCompressSync(new Uint8Array(stream.bytes));
  const file = new Writer();
  file.raw(new TextEncoder().encode("wOF2"));
  file.u32(new DataView(ttf.buffer, ttf.byteOffset).getUint32(0));
  file.u32(0); // length, unread
  file.u16(order.length);
  file.u16(0);
  file.u32(ttf.length);
  file.u32(compressed.length);
  for (let i = 0; i < 6; i++) file.u32(0); // versions, metadata and private block
  file.raw(directory.bytes);
  file.raw(compressed);
  return new Uint8Array(file.bytes);
}
