// WOFF2 to sfnt, after the W3C WOFF2 recommendation: brotli-decompress the
// table stream and rebuild the glyf and loca tables WOFF2 stores transformed.
// A transformed hmtx and font collections are refused: no embedded font seen
// so far uses them, and a refused font only keeps the default font in the PDF.

import { decompress } from "brotli/decompress";
import { Reader } from "./fontReader";
import { buildSfnt, MAX_FONT_BYTES, type Table } from "./woff";
import { rebuildGlyf } from "./woff2Glyf";

const HEADER_BYTES = 48;
// Fonts embedded in an SVG are subsets, a few KB each; a whole CJK face is a
// few MB. Past this, a refused font only keeps the default font in the PDF.
const MAX_COMPRESSED_BYTES = 1024 * 1024;
const COLLECTION = 0x74746366; // "ttcf"
const GLYF = 0x676c7966;
const LOCA = 0x6c6f6361;
const HEAD = 0x68656164;
// The tags a directory entry names by index (flags & 63), in the spec's order.
const KNOWN_TAGS =
  "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill";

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
  const glyfOrLoca = tag === GLYF || tag === LOCA;
  // glyf and loca are transformed at version 0 and stored as is at 3; any
  // other table is stored as is at 0. The rest are transforms we do not undo.
  if (glyfOrLoca ? version !== 0 && version !== 3 : version !== 0) {
    throw new TypeError("unsupported WOFF2 transform");
  }
  const transformed = glyfOrLoca && version === 0;
  const stored = transformed ? r.base128() : length;
  // A transformed loca is rebuilt from glyf and stores nothing.
  if (transformed && tag === LOCA && stored !== 0) throw new TypeError("WOFF2 loca stores data");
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
  // brotli.js can spend microseconds per input byte, on the main thread.
  if (compressedSize > MAX_COMPRESSED_BYTES) throw new RangeError("WOFF2 stream over the size cap");
  r.pos = HEADER_BYTES;
  const entries = Array.from({ length: count }, () => readEntry(r));
  if (new Set(entries.map((e) => e.tag)).size !== count) {
    throw new TypeError("WOFF2 font names a table twice");
  }
  const isTransformed = (tag: number) => entries.find((e) => e.tag === tag)?.transformed ?? false;
  if (isTransformed(GLYF) !== isTransformed(LOCA)) {
    throw new TypeError("WOFF2 glyf and loca must be transformed together");
  }

  const streamSize = entries.reduce((sum, e) => sum + e.stored, 0);
  const declared = entries.reduce((sum, e) => sum + e.length, 0);
  if (streamSize > MAX_FONT_BYTES || declared > MAX_FONT_BYTES) {
    throw new RangeError("WOFF2 font over the size cap");
  }
  // Given a size, brotli throws rather than grow past it, and stops at the
  // end of its input (patches/brotli@2.2.0.patch), so a small stream can
  // neither inflate to gigabytes nor replay itself.
  const stream = decompress(r.slice(compressedSize), streamSize);
  if (stream.length !== streamSize) throw new RangeError("WOFF2 table stream size mismatch");

  const data = new Map<number, Uint8Array>();
  let offset = 0;
  for (const e of entries) {
    data.set(e.tag, stream.subarray(offset, offset + e.stored));
    offset += e.stored;
  }
  if (isTransformed(GLYF)) {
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
