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
  // 255UInt16, in the shortest of its four forms.
  u255 = (v: number) => {
    if (v < 253) this.u8(v);
    else if (v < 506) this.bytes.push(255, v - 253);
    else if (v < 762) this.bytes.push(254, v - 506);
    else {
      this.u8(253);
      this.u16(v);
    }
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

/** A point's deltas in the four-byte triplet form, which holds any pair. */
function wideTriplet(dx: number, dy: number): [number, number[]] {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  return [124 + (dx >= 0 ? 1 : 0) + (dy >= 0 ? 2 : 0), [ax >> 8, ax & 0xff, ay >> 8, ay & 0xff]];
}

/** A point's deltas in the smallest triplet form, as the reference encoder picks it. */
function triplet(dx: number, dy: number): [number, number[]] {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const xSign = dx < 0 ? 0 : 1;
  const ySign = dy < 0 ? 0 : 1;
  const signs = xSign + 2 * ySign;
  if (dx === 0 && ay < 1280) return [((ay & 0xf00) >> 7) + ySign, [ay & 0xff]];
  if (dy === 0 && ax < 1280) return [10 + ((ax & 0xf00) >> 7) + xSign, [ax & 0xff]];
  if (ax < 65 && ay < 65) {
    const code = 20 + ((ax - 1) & 0x30) + (((ay - 1) & 0x30) >> 2) + signs;
    return [code, [(((ax - 1) & 0xf) << 4) | ((ay - 1) & 0xf)]];
  }
  if (ax < 769 && ay < 769) {
    const code = 84 + 12 * (((ax - 1) & 0x300) >> 8) + (((ay - 1) & 0x300) >> 6) + signs;
    return [code, [(ax - 1) & 0xff, (ay - 1) & 0xff]];
  }
  if (ax < 4096 && ay < 4096) {
    return [120 + signs, [ax >> 4, ((ax & 0xf) << 4) | (ay >> 8), ay & 0xff]];
  }
  return wideTriplet(dx, dy);
}

/** The WOFF2 glyf transform of a TrueType glyf table, with every bounding box explicit. */
function transformGlyf(
  glyf: Uint8Array,
  loca: number[],
  indexFormat: number,
  wide: boolean,
): Uint8Array {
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
      const [code, bytes] = wide ? wideTriplet(dxs[p], dys[p]) : triplet(dxs[p], dys[p]);
      flags.u8((flag & 0x01 ? 0 : 0x80) | code);
      glyphs.raw(bytes);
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

/**
 * A TrueType font as a WOFF2 file with its glyf and loca tables transformed, as
 * a browser font or D2 embeds one. `wide` writes every point in the four-byte
 * triplet form; `omit` leaves tables out.
 */
export function ttfToWoff2(
  ttf: Uint8Array,
  { wide = false, omit = [] as string[] } = {},
): Uint8Array {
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
  const glyf = transformGlyf(table("glyf"), loca, indexFormat, wide);
  // The transformed loca must follow glyf.
  const order = tables.filter((t) => t.tag !== "loca" && !omit.includes(t.tag));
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
