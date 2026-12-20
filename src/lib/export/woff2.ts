// WOFF2 to sfnt, after the W3C WOFF2 recommendation: brotli-decompress the
// table stream and rebuild the glyf and loca tables WOFF2 stores transformed.
// A transformed hmtx and font collections are refused: no embedded font seen
// so far uses them, and a refused font only keeps the default font in the PDF.

import { decompress } from "brotli/decompress";
import { buildSfnt, MAX_FONT_BYTES, type Table } from "./woff";

const HEADER_BYTES = 48;
const COLLECTION = 0x74746366; // "ttcf"
const GLYF = 0x676c7966;
const LOCA = 0x6c6f6361;
const HEAD = 0x68656164;
// The tags a directory entry names by index (flags & 63), in the spec's order.
const KNOWN_TAGS =
  "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill";

/** A cursor over big-endian bytes that throws instead of reading past the end. */
class Reader {
  private view: DataView;
  pos = 0;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private take(length: number): number {
    const at = this.pos;
    if (at + length > this.bytes.length) throw new RangeError("WOFF2 data out of bounds");
    this.pos += length;
    return at;
  }

  u8 = () => this.view.getUint8(this.take(1));
  u16 = () => this.view.getUint16(this.take(2));
  i16 = () => this.view.getInt16(this.take(2));
  u32 = () => this.view.getUint32(this.take(4));
  slice = (length: number) => {
    const at = this.take(length);
    return this.bytes.subarray(at, at + length);
  };

  base128(): number {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.u8();
      if (i === 0 && byte === 0x80) throw new RangeError("WOFF2 number has a leading zero");
      value = value * 128 + (byte & 0x7f);
      if (value > 0xffffffff) throw new RangeError("WOFF2 number overflows");
      if (!(byte & 0x80)) return value;
    }
    throw new RangeError("WOFF2 number too long");
  }

  u255(): number {
    const code = this.u8();
    if (code === 253) return this.u16();
    if (code === 254) return this.u8() + 506;
    if (code === 255) return this.u8() + 253;
    return code;
  }
}

interface Entry {
  tag: number;
  length: number;
  transformed: boolean;
  stored: number;
}

function readEntry(r: Reader): Entry {
  const flags = r.u8();
  const index = flags & 0x3f;
  const tag =
    index === 0x3f
      ? r.u32()
      : new DataView(
          new TextEncoder().encode(KNOWN_TAGS.slice(index * 5, index * 5 + 4)).buffer,
        ).getUint32(0);
  const version = flags >> 6;
  const length = r.base128();
  // glyf and loca are transformed at version 0; every other table above it.
  const transformed = tag === GLYF || tag === LOCA ? version === 0 : version !== 0;
  const stored = transformed ? r.base128() : length;
  if (transformed && tag !== GLYF && tag !== LOCA)
    throw new TypeError("unsupported WOFF2 transform");
  return { tag, length, transformed, stored };
}

export function unpackWoff2(font: Uint8Array): Uint8Array {
  const r = new Reader(font);
  r.pos = 4;
  const flavor = r.u32();
  if (flavor === COLLECTION) throw new TypeError("WOFF2 font collections are not supported");
  r.pos = 12;
  const count = r.u16();
  r.pos = 20;
  const compressedSize = r.u32();
  r.pos = HEADER_BYTES;
  const entries = Array.from({ length: count }, () => readEntry(r));

  const streamSize = entries.reduce((sum, e) => sum + e.stored, 0);
  const declared = entries.reduce((sum, e) => sum + e.length, 0);
  if (streamSize > MAX_FONT_BYTES || declared > MAX_FONT_BYTES) {
    throw new RangeError("WOFF2 font over the size cap");
  }
  // brotli writes into a buffer of exactly this size and throws past it.
  const stream = decompress(r.slice(compressedSize), streamSize);
  if (stream.length !== streamSize) throw new RangeError("WOFF2 table stream size mismatch");

  const data = new Map<number, Uint8Array>();
  let offset = 0;
  for (const e of entries) {
    data.set(e.tag, stream.subarray(offset, offset + e.stored));
    offset += e.stored;
  }
  const glyf = entries.find((e) => e.tag === GLYF);
  if (glyf?.transformed) {
    const rebuilt = rebuildGlyf(data.get(GLYF)!);
    data.set(GLYF, rebuilt.glyf);
    data.set(LOCA, rebuilt.loca);
    const head = data.get(HEAD);
    if (head === undefined || head.length < 54) throw new TypeError("WOFF2 font has no head table");
    const fixed = head.slice();
    new DataView(fixed.buffer).setInt16(50, rebuilt.indexFormat);
    data.set(HEAD, fixed);
  }

  const tables: Table[] = entries
    .map((e) => ({ tag: e.tag, data: data.get(e.tag)!, checksum: 0 }))
    .sort((a, b) => a.tag - b.tag);
  for (const table of tables) table.checksum = checksum(table.data);
  return buildSfnt(flavor, tables);
}

function checksum(data: Uint8Array): number {
  const words = new Uint8Array((data.length + 3) & ~3);
  words.set(data);
  const view = new DataView(words.buffer);
  let sum = 0;
  for (let i = 0; i < words.length; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
  return sum;
}

// Composite glyph flags.
const ARGS_ARE_WORDS = 0x0001;
const HAVE_SCALE = 0x0008;
const MORE_COMPONENTS = 0x0020;
const HAVE_XY_SCALE = 0x0040;
const HAVE_2X2 = 0x0080;
const HAVE_INSTRUCTIONS = 0x0100;
// Simple glyph flags.
const ON_CURVE = 0x01;
const OVERLAP_SIMPLE = 0x40;

function rebuildGlyf(transformed: Uint8Array) {
  const header = new Reader(transformed);
  header.u16(); // reserved
  const options = header.u16();
  const numGlyphs = header.u16();
  const indexFormat = header.u16();
  const sizes = Array.from({ length: 7 }, () => header.u32());
  const [nContours, nPoints, flags, glyphs, composites, bboxes, instructions] = sizes.map(
    (size) => new Reader(header.slice(size)),
  );
  const bboxBitmap = bboxes.slice(((numGlyphs + 31) >> 5) << 2);
  const overlapBitmap = options & 1 ? header.slice((numGlyphs + 7) >> 3) : null;
  const bit = (bitmap: Uint8Array | null, i: number) =>
    bitmap !== null && (bitmap[i >> 3] & (0x80 >> (i & 7))) !== 0;

  const out: Uint8Array[] = [];
  const loca = [0];
  let total = 0;
  for (let id = 0; id < numGlyphs; id++) {
    const contours = nContours.i16();
    let glyph: Uint8Array;
    if (contours === 0) {
      if (bit(bboxBitmap, id)) throw new TypeError("WOFF2 empty glyph has a bounding box");
      glyph = new Uint8Array(0);
    } else if (contours > 0) {
      glyph = simpleGlyph(contours, bit(overlapBitmap, id), bit(bboxBitmap, id) ? bboxes : null);
    } else {
      if (!bit(bboxBitmap, id)) throw new TypeError("WOFF2 composite glyph has no bounding box");
      glyph = compositeGlyph(bboxes);
    }
    out.push(glyph);
    total += (glyph.length + 3) & ~3;
    if (total > MAX_FONT_BYTES) throw new RangeError("WOFF2 glyf table over the size cap");
    loca.push(total);
  }

  function simpleGlyph(contours: number, overlap: boolean, bbox: Reader | null): Uint8Array {
    const ends: number[] = [];
    let points = 0;
    for (let c = 0; c < contours; c++) {
      points += nPoints.u255();
      ends.push(points - 1);
    }
    if (points > 0xffff) throw new RangeError("WOFF2 glyph has too many points");
    const onCurve: boolean[] = [];
    const xs: number[] = [];
    const ys: number[] = [];
    let x = 0;
    let y = 0;
    for (let p = 0; p < points; p++) {
      const flag = flags.u8();
      onCurve.push(!(flag & 0x80));
      const [dx, dy] = triplet(flag & 0x7f, glyphs);
      x += dx;
      y += dy;
      xs.push(x);
      ys.push(y);
    }
    const program = instructions.slice(glyphs.u255());
    const [xMin, yMin, xMax, yMax] = bbox
      ? [bbox.i16(), bbox.i16(), bbox.i16(), bbox.i16()]
      : [min(xs), min(ys), max(xs), max(ys)];

    // ponytail: every coordinate as a full int16, no flag repeats; a bigger
    // glyf than the original, which pdfkit subsets anyway.
    const glyph = new Uint8Array(10 + 2 * contours + 2 + program.length + 5 * points);
    const w = new DataView(glyph.buffer);
    let at = 0;
    for (const v of [contours, xMin, yMin, xMax, yMax, ...ends, program.length]) {
      w.setInt16(at, v);
      at += 2;
    }
    glyph.set(program, at);
    at += program.length;
    for (let p = 0; p < points; p++) {
      glyph[at++] = (onCurve[p] ? ON_CURVE : 0) | (p === 0 && overlap ? OVERLAP_SIMPLE : 0);
    }
    for (const coords of [xs, ys]) {
      for (let p = 0; p < points; p++) {
        w.setInt16(at, coords[p] - (p === 0 ? 0 : coords[p - 1]));
        at += 2;
      }
    }
    return glyph;
  }

  function compositeGlyph(bbox: Reader): Uint8Array {
    const head = bbox.slice(8);
    const start = composites.pos;
    let flag: number;
    let hasInstructions = false;
    do {
      flag = composites.u16();
      composites.u16(); // glyph index
      composites.slice(flag & ARGS_ARE_WORDS ? 4 : 2);
      if (flag & HAVE_SCALE) composites.slice(2);
      else if (flag & HAVE_XY_SCALE) composites.slice(4);
      else if (flag & HAVE_2X2) composites.slice(8);
      hasInstructions ||= (flag & HAVE_INSTRUCTIONS) !== 0;
    } while (flag & MORE_COMPONENTS);
    const components = composites.bytes.subarray(start, composites.pos);
    const program = hasInstructions ? instructions.slice(glyphs.u255()) : null;

    const glyph = new Uint8Array(10 + components.length + (program ? 2 + program.length : 0));
    const w = new DataView(glyph.buffer);
    w.setInt16(0, -1);
    glyph.set(head, 2);
    glyph.set(components, 10);
    if (program) {
      w.setUint16(10 + components.length, program.length);
      glyph.set(program, 12 + components.length);
    }
    return glyph;
  }

  const glyfBytes = new Uint8Array(total);
  let at = 0;
  for (const glyph of out) {
    glyfBytes.set(glyph, at);
    at += (glyph.length + 3) & ~3;
  }
  // The rebuilt glyf can outgrow the short offsets the original used.
  const longOffsets = indexFormat !== 0 || total / 2 > 0xffff;
  const locaBytes = new Uint8Array(loca.length * (longOffsets ? 4 : 2));
  const lw = new DataView(locaBytes.buffer);
  loca.forEach((offset, i) => {
    if (longOffsets) lw.setUint32(i * 4, offset);
    else lw.setUint16(i * 2, offset / 2);
  });
  return { glyf: glyfBytes, loca: locaBytes, indexFormat: longOffsets ? 1 : 0 };
}

// Loops, not Math.min(...values): a glyph's 65535 points would pass the argument limit.
const min = (values: number[]) => values.reduce((a, b) => Math.min(a, b), 0x7fff);
const max = (values: number[]) => values.reduce((a, b) => Math.max(a, b), -0x8000);

const withSign = (flag: number, value: number) => (flag & 1 ? value : -value);

/** One point's x and y deltas, packed by the WOFF2 triplet encoding. */
function triplet(flag: number, data: Reader): [number, number] {
  if (flag < 10) return [0, withSign(flag, ((flag & 14) << 7) + data.u8())];
  if (flag < 20) return [withSign(flag, (((flag - 10) & 14) << 7) + data.u8()), 0];
  if (flag < 84) {
    const b0 = flag - 20;
    const b1 = data.u8();
    return [
      withSign(flag, 1 + (b0 & 0x30) + (b1 >> 4)),
      withSign(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f)),
    ];
  }
  if (flag < 120) {
    const b0 = flag - 84;
    return [
      withSign(flag, 1 + (Math.floor(b0 / 12) << 8) + data.u8()),
      withSign(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + data.u8()),
    ];
  }
  if (flag < 124) {
    const b0 = data.u8();
    const b1 = data.u8();
    const b2 = data.u8();
    return [withSign(flag, (b0 << 4) + (b1 >> 4)), withSign(flag >> 1, ((b1 & 0x0f) << 8) + b2)];
  }
  return [withSign(flag, data.u16()), withSign(flag >> 1, data.u16())];
}
