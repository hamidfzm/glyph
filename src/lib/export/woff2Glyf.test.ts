import { describe, expect, it } from "vitest";
import { rebuildGlyf } from "./woff2Glyf";

interface Streams {
  numGlyphs: number;
  nContours: number[];
  nPoints?: number[];
  flags?: Uint8Array;
  glyphs?: Uint8Array;
  composites?: number[];
  /** Glyph ids with an explicit bounding box, and the boxes' bytes in order. */
  boxed?: number[];
  boxes?: number[];
  instructions?: number[];
  overlap?: number[];
}

const bitmap = (bytes: number, ids: number[]) => {
  const out = new Uint8Array(bytes);
  for (const id of ids) out[id >> 3] |= 0x80 >> (id & 7);
  return out;
};

// 255UInt16: one byte below 253, else 253 and a big-endian word.
const u255 = (values: number[]) => values.flatMap((v) => (v < 253 ? [v] : [253, v >> 8, v & 0xff]));

/** A transformed glyf table (transform version 0) from its streams. */
function transformed(s: Streams): Uint8Array {
  const nContours = new Uint8Array(s.nContours.length * 2);
  s.nContours.forEach((c, i) => {
    new DataView(nContours.buffer).setInt16(i * 2, c);
  });
  const bboxes = new Uint8Array([
    ...bitmap(((s.numGlyphs + 31) >> 5) << 2, s.boxed ?? []),
    ...(s.boxes ?? []),
  ]);
  const streams = [
    nContours,
    new Uint8Array(u255(s.nPoints ?? [])),
    s.flags ?? new Uint8Array(0),
    s.glyphs ?? new Uint8Array(0),
    new Uint8Array(s.composites ?? []),
    bboxes,
    new Uint8Array(s.instructions ?? []),
  ];
  const overlap = s.overlap ? bitmap((s.numGlyphs + 7) >> 3, s.overlap) : new Uint8Array(0);
  const size = 36 + streams.reduce((n, b) => n + b.length, 0) + overlap.length;
  const out = new Uint8Array(size);
  const w = new DataView(out.buffer);
  w.setUint16(2, s.overlap ? 1 : 0);
  w.setUint16(4, s.numGlyphs);
  streams.forEach((b, i) => {
    w.setUint32(8 + i * 4, b.length);
  });
  let at = 36;
  for (const b of [...streams, overlap]) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}

const word = (v: number) => [(v >> 8) & 0xff, v & 0xff];

describe("rebuildGlyf", () => {
  it("refuses an empty glyph with a bounding box", () => {
    const glyf = transformed({ numGlyphs: 1, nContours: [0], boxed: [0], boxes: Array(8).fill(0) });
    expect(() => rebuildGlyf(glyf)).toThrow("empty glyph has a bounding box");
  });

  it("refuses a composite glyph without a bounding box", () => {
    const glyf = transformed({ numGlyphs: 1, nContours: [-1] });
    expect(() => rebuildGlyf(glyf)).toThrow("composite glyph has no bounding box");
  });

  it("refuses a glyph with more points than TrueType can number", () => {
    const glyf = transformed({ numGlyphs: 1, nContours: [2], nPoints: [40000, 40000] });
    expect(() => rebuildGlyf(glyf)).toThrow("too many points");
  });

  it("refuses a glyf that rebuilds past the size cap", () => {
    // 103 glyphs of 65535 points: each point a byte of flag and a byte of
    // delta in, five bytes out, so 13 MB of zeros rebuild to over 32 MiB.
    const glyphs = 103;
    const points = 65535 * glyphs;
    const deltas = new Uint8Array(points + glyphs); // a zero instruction length after each glyph
    const glyf = transformed({
      numGlyphs: glyphs,
      nContours: Array(glyphs).fill(1),
      nPoints: Array(glyphs).fill(65535),
      flags: new Uint8Array(points),
      glyphs: deltas,
    });
    expect(() => rebuildGlyf(glyf)).toThrow("glyf table over the size cap");
  });

  it("marks the first point of an overlapping simple glyph", () => {
    // One point at (0, 5): flag 1 is a positive y delta read from one byte.
    const glyf = transformed({
      numGlyphs: 1,
      nContours: [1],
      nPoints: [1],
      flags: new Uint8Array([1]),
      glyphs: new Uint8Array([5, 0]),
      overlap: [0],
    });
    const { glyf: out } = rebuildGlyf(glyf);
    // 10-byte header, one end point, a zero instruction length, then the flag.
    expect(out[14]).toBe(0x01 | 0x40);
  });

  it("copies composite components in each scale form, with their instructions", () => {
    const components = [
      ...[...word(0x0020 | 0x0008), ...word(1), 0, 0, ...word(0x4000)], // scale
      ...[...word(0x0020 | 0x0040), ...word(2), 0, 0, ...word(1), ...word(2)], // x and y scale
      ...[
        ...word(0x0100 | 0x0080),
        ...word(3),
        0,
        0,
        ...word(1),
        ...word(2),
        ...word(3),
        ...word(4),
      ], // 2x2
    ];
    const box = [...word(1), ...word(2), ...word(3), ...word(4)];
    const glyf = transformed({
      numGlyphs: 1,
      nContours: [-1],
      composites: components,
      boxed: [0],
      boxes: box,
      glyphs: new Uint8Array([2]),
      instructions: [0xb0, 0x01],
    });
    const { glyf: out, loca } = rebuildGlyf(glyf);
    const expected = [0xff, 0xff, ...box, ...components, ...word(2), 0xb0, 0x01];
    expect(Array.from(out.subarray(0, expected.length))).toEqual(expected);
    // Short loca: the glyph's padded end, halved.
    expect(Array.from(loca)).toEqual([0, 0, ...word(((expected.length + 3) & ~3) / 2)]);
  });
});
