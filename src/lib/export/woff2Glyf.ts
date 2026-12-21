// The WOFF2 glyf transform undone: the TrueType glyf and loca tables rebuilt
// from the transformed glyf's streams, after the W3C WOFF2 recommendation.

import { Reader } from "./fontReader";
import { MAX_FONT_BYTES } from "./woff";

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

export function rebuildGlyf(transformed: Uint8Array) {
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

    // Every coordinate as a full int16, with no flag repeats: a bigger glyf
    // than the original, which pdfkit subsets anyway.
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
