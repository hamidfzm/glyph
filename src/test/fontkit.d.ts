// fontkit ships no type declarations; tests read glyphs back through it.
declare module "fontkit" {
  interface Glyph {
    advanceWidth: number;
    path: { toSVG(): string };
  }
  export interface Font {
    numGlyphs: number;
    getGlyph(id: number): Glyph;
    createSubset(): { includeGlyph(id: number): number; encode(): Uint8Array };
  }
  export function create(buffer: Uint8Array): Font;
}
