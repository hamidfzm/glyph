// @vitest-environment node
// Node, for D2's Node build (a worker thread) and fontkit's.
import { brotliCompressSync, constants } from "node:zlib";
import { D2 } from "@d2lang/d2";
import { create, type Font } from "fontkit";
import { describe, expect, it } from "vitest";
import { robotoFace } from "@/test/robotoVfs";
import { ttfToWoff2 } from "@/test/woff2";
import { toSfnt } from "./woff";

function expectSameGlyphs(actual: Font, expected: Font) {
  expect(actual.numGlyphs).toBe(expected.numGlyphs);
  for (let id = 0; id < expected.numGlyphs; id++) {
    expect(actual.getGlyph(id).path.toSVG()).toBe(expected.getGlyph(id).path.toSVG());
    expect(actual.getGlyph(id).advanceWidth).toBe(expected.getGlyph(id).advanceWidth);
  }
}

const TRUETYPE = "\0\x01\0\0";
const DATA_ENTRY = [0x3f, ...new TextEncoder().encode("data")];

/** A WOFF2 header and directory, with a brotli stream, for the refusal cases. */
function woff2(
  flavor: string,
  directory: number[],
  stream = new Uint8Array(0),
  { count = 1, compressed = brotli(stream) }: { count?: number; compressed?: Uint8Array } = {},
): Uint8Array {
  const file = new Uint8Array(48 + directory.length + compressed.length);
  const view = new DataView(file.buffer);
  file.set(new TextEncoder().encode("wOF2"));
  file.set(new TextEncoder().encode(flavor), 4);
  view.setUint16(12, count);
  view.setUint32(20, compressed.length);
  file.set(directory, 48);
  file.set(compressed, 48 + directory.length);
  return file;
}

const brotli = (data: Uint8Array) =>
  new Uint8Array(brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }));

/** Little-endian bit writer, as brotli packs its fields. */
class Bits {
  bits: number[] = [];
  write(value: number, count: number) {
    for (let i = 0; i < count; i++) this.bits.push((value >>> i) & 1);
  }
  bytes(): Uint8Array {
    while (this.bits.length % 8) this.bits.push(0);
    const out = new Uint8Array(this.bits.length / 8);
    this.bits.forEach((bit, i) => {
      out[i >> 3] |= bit << (i & 7);
    });
    return out;
  }
}

/**
 * A brotli stream whose last block reads past the end of the input. brotli.js
 * then wrapped its count of bits left to about 2^32 and replayed its 8 KiB
 * input ring, here a metadata block that skips back to itself, for minutes.
 */
function streamPastItsEnd(): Uint8Array {
  const skip = 8229;
  const head = new Bits();
  // Window bits, then a metadata block skipping `skip` bytes.
  for (const [value, count] of [
    [0, 1],
    [0, 1],
    [3, 2],
    [0, 1],
    [2, 2],
    [skip - 1, 16],
  ]) {
    head.write(value, count);
  }
  const block = new Bits();
  // A compressed block of 1 MiB, one symbol per tree, whose input ends early.
  for (const [value, count] of [
    [0, 1],
    [1, 2],
    [1024 * 1024 - 1, 20],
    [0, 1],
    [0, 1],
    [0, 1],
    [0, 1],
    [0, 2],
    [0, 4],
    [0, 2],
    [0, 1],
    [0, 1],
    [1, 2],
    [0, 2],
    [0x41, 8],
    [1, 2],
    [0, 2],
    [703, 10],
    [1, 2],
    [0, 2],
    [0, 6],
  ]) {
    block.write(value, count);
  }
  const start = head.bytes();
  const end = block.bytes();
  const stream = new Uint8Array(start.length + skip + end.length);
  stream.set(start);
  stream.set(end, start.length + skip);
  // Bytes the first pass skipped and a wrapped reader would replay: a metadata
  // block skipping one byte, then one skipping back to itself.
  stream.set([0x2c, 0, 0], 85);
  stream.set([0x26, 0xff, 0x07], 88);
  return stream;
}

describe("toSfnt on WOFF2", () => {
  it("unpacks every font a D2 diagram embeds into the glyphs the WOFF2 holds", async () => {
    const d2 = new D2();
    try {
      const { diagram, renderOptions } = await d2.compile(
        "a: regular -> b: **bold**\nc: |md\n*italic* `mono`\n|",
      );
      const svg = await d2.render(diagram, renderOptions);
      const fonts = Array.from(svg.matchAll(/data:font\/woff2;base64,([\w+/=]+)/g), (match) =>
        Uint8Array.from(Buffer.from(match[1], "base64")),
      );
      expect(fonts.length).toBeGreaterThanOrEqual(4);
      for (const font of fonts) {
        const sfnt = await toSfnt(font);
        // fontkit draws a WOFF2 font's glyphs right; only its subsetter breaks on one.
        const unpacked = create(sfnt);
        expectSameGlyphs(unpacked, create(font));
        // pdfkit embeds a subset, so the glyphs must survive one.
        const subset = unpacked.createSubset();
        for (let id = 0; id < unpacked.numGlyphs; id++) subset.includeGlyph(id);
        expectSameGlyphs(create(subset.encode()), unpacked);
      }
    } finally {
      await d2.dispose();
    }
  });

  it("rebuilds composite and hinted glyphs, in every point encoding", async () => {
    const ttf = robotoFace("Roboto-Italic.ttf");
    expectSameGlyphs(create(await toSfnt(ttfToWoff2(ttf))), create(ttf));
    expectSameGlyphs(create(await toSfnt(ttfToWoff2(ttf, { wide: true }))), create(ttf));
  });

  it("refuses a transformed glyf without the head table its loca format lives in", async () => {
    const font = ttfToWoff2(robotoFace("Roboto-Italic.ttf"), { omit: ["head"] });
    await expect(toSfnt(font)).rejects.toThrow("no head table");
  });

  it("refuses a malformed directory number", async () => {
    const data = [0x3f, ...new TextEncoder().encode("data")];
    // A leading zero group, then six groups where five is the most.
    await expect(toSfnt(woff2(TRUETYPE, [...data, 0x80, 4]))).rejects.toThrow("leading zero");
    await expect(
      toSfnt(woff2(TRUETYPE, [...data, 0x81, 0x81, 0x81, 0x81, 0x81, 1])),
    ).rejects.toThrow("too long");
  });

  it("refuses a font collection", async () => {
    await expect(toSfnt(woff2("ttcf", []))).rejects.toThrow(TypeError);
  });

  it("refuses a transformed hmtx table", async () => {
    // Known tag 3 (hmtx) at transform version 1, 4 bytes, transformed to 4.
    const font = woff2(TRUETYPE, [0x43, 4, 4], new Uint8Array(4));
    await expect(toSfnt(font)).rejects.toThrow(TypeError);
  });

  it("refuses a font that declares more than the size cap, before decompressing it", async () => {
    // An arbitrary-tag entry declaring 1 GiB (base128 0x84 0x80 0x80 0x80 0x00).
    const font = woff2(TRUETYPE, [
      0x3f,
      ...new TextEncoder().encode("data"),
      0x84,
      0x80,
      0x80,
      0x80,
      0,
    ]);
    await expect(toSfnt(font)).rejects.toThrow("over the size cap");
  });

  // Brotli would grow its output to whatever the stream holds: 16 MiB here,
  // from a few hundred bytes, for a table declared as 4.
  it("stops a stream that inflates past the tables it declares", async () => {
    const font = woff2(TRUETYPE, [...DATA_ENTRY, 4], new Uint8Array(16 * 1024 * 1024));
    expect(font.length).toBeLessThan(4096);
    await expect(toSfnt(font)).rejects.toThrow("Output buffer is not large enough");
  });

  it("stops at the end of a stream that reads past it", async () => {
    // A data entry declaring 1.6 MB (base128 0xe1 0xd4 0x00), room for the
    // block. Unpatched, brotli reads on past the end: this stream then fails
    // on a bad code, and others replay their input ring for minutes.
    const font = woff2(TRUETYPE, [...DATA_ENTRY, 0xe1, 0xd4, 0x00], undefined, {
      compressed: streamPastItsEnd(),
    });
    await expect(toSfnt(font)).rejects.toThrow("Unexpected end of input");
  });

  it("refuses a compressed stream over its size cap, before decompressing it", async () => {
    const font = woff2(TRUETYPE, [...DATA_ENTRY, 4], new Uint8Array(4));
    new DataView(font.buffer).setUint32(20, 1024 * 1024 + 1);
    await expect(toSfnt(font)).rejects.toThrow("stream over the size cap");
  });

  it("keeps glyf and loca stored without the transform as they are", async () => {
    // glyf and loca (known tags 10 and 11) at transform version 3: stored.
    const stream = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const sfnt = await toSfnt(woff2(TRUETYPE, [0xca, 4, 0xcb, 4], stream, { count: 2 }));
    const text = Array.from(sfnt).join(",");
    expect(text).toContain("1,2,3,4");
    expect(text).toContain("5,6,7,8");
  });

  it("refuses a directory the spec does not allow", async () => {
    // glyf (known tag 10) at the reserved transform version 1.
    await expect(toSfnt(woff2(TRUETYPE, [0x4a, 4]))).rejects.toThrow("unsupported WOFF2 transform");
    // glyf and loca transformed, with loca storing 4 bytes.
    const locaWithData = woff2(TRUETYPE, [0x0a, 4, 4, 0x0b, 4, 4], new Uint8Array(8), { count: 2 });
    await expect(toSfnt(locaWithData)).rejects.toThrow("loca stores data");
    const twice = woff2(TRUETYPE, [...DATA_ENTRY, 4, ...DATA_ENTRY, 4], new Uint8Array(8), {
      count: 2,
    });
    await expect(toSfnt(twice)).rejects.toThrow("names a table twice");
  });

  it("refuses a glyf and loca that are not transformed together", async () => {
    // Known tag 10 (glyf) at version 0, transformed, with no loca.
    await expect(toSfnt(woff2(TRUETYPE, [0x0a, 4, 4], new Uint8Array(4)))).rejects.toThrow(
      "transformed together",
    );
    // Known tag 11 (loca) at version 0, transformed, with no glyf.
    await expect(toSfnt(woff2(TRUETYPE, [0x0b, 4, 0]))).rejects.toThrow("transformed together");
  });

  it("refuses a table stream shorter than its tables", async () => {
    const font = woff2(TRUETYPE, [...DATA_ENTRY, 8], new Uint8Array(4));
    await expect(toSfnt(font)).rejects.toThrow(RangeError);
  });

  it("refuses a directory that runs past the file", async () => {
    await expect(toSfnt(woff2(TRUETYPE, [0x3f]))).rejects.toThrow(RangeError);
  });
});
