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

/** A WOFF2 header and directory, with a brotli stream, for the refusal cases. */
function woff2(flavor: string, directory: number[], stream = new Uint8Array(0)): Uint8Array {
  const compressed = brotliCompressSync(stream, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
  });
  const file = new Uint8Array(48 + directory.length + compressed.length);
  const view = new DataView(file.buffer);
  file.set(new TextEncoder().encode("wOF2"));
  file.set(new TextEncoder().encode(flavor), 4);
  view.setUint16(12, 1);
  view.setUint32(20, compressed.length);
  file.set(directory, 48);
  file.set(compressed, 48 + directory.length);
  return file;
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
    await expect(toSfnt(woff2("\0\x01\0\0", [...data, 0x80, 4]))).rejects.toThrow("leading zero");
    await expect(
      toSfnt(woff2("\0\x01\0\0", [...data, 0x81, 0x81, 0x81, 0x81, 0x81, 1])),
    ).rejects.toThrow("too long");
  });

  it("refuses a font collection", async () => {
    await expect(toSfnt(woff2("ttcf", []))).rejects.toThrow(TypeError);
  });

  it("refuses a transformed hmtx table", async () => {
    // Known tag 3 (hmtx) at transform version 1, 4 bytes, transformed to 4.
    const font = woff2("\0\x01\0\0", [0x43, 4, 4], new Uint8Array(4));
    await expect(toSfnt(font)).rejects.toThrow(TypeError);
  });

  it("refuses a font that declares more than the size cap, before decompressing it", async () => {
    // An arbitrary-tag entry declaring 1 GiB (base128 0x84 0x80 0x80 0x80 0x00).
    const font = woff2("\0\x01\0\0", [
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
    const font = woff2(
      "\0\x01\0\0",
      [0x3f, ...new TextEncoder().encode("data"), 4],
      new Uint8Array(16 * 1024 * 1024),
    );
    expect(font.length).toBeLessThan(4096);
    await expect(toSfnt(font)).rejects.toThrow("Output buffer is not large enough");
  });

  it("refuses a glyf and loca that are not transformed together", async () => {
    // Known tag 10 (glyf) at version 0, transformed, with no loca.
    await expect(toSfnt(woff2("\0\x01\0\0", [0x0a, 4, 4], new Uint8Array(4)))).rejects.toThrow(
      "transformed together",
    );
    // Known tag 11 (loca) at version 0, transformed, with no glyf.
    await expect(toSfnt(woff2("\0\x01\0\0", [0x0b, 4, 0]))).rejects.toThrow("transformed together");
  });

  it("refuses a table stream shorter than its tables", async () => {
    const font = woff2(
      "\0\x01\0\0",
      [0x3f, ...new TextEncoder().encode("data"), 8],
      new Uint8Array(4),
    );
    await expect(toSfnt(font)).rejects.toThrow(RangeError);
  });

  it("refuses a directory that runs past the file", async () => {
    await expect(toSfnt(woff2("\0\x01\0\0", [0x3f]))).rejects.toThrow(RangeError);
  });
});
