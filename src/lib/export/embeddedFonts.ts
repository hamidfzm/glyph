// Fonts that SVGs embed, registered with pdfmake so SVG text can be drawn in
// them (see svgFonts). A font is named as the walker meets it, synchronously,
// and registered in the background; a PDF build awaits `embeddedFontsReady`
// before it starts.

import { base64ToBytes, bytesToBase64 } from "@/lib/base64";
import { toSfnt } from "./woff";

interface EmbeddedFont {
  family: string;
  ready: Promise<void>;
}

// By font data (base64): the same font, as when the same diagram is exported
// again, registers once per session.
const fonts = new Map<string, EmbeddedFont>();

// pdfmake keeps every registered font for the session, and a WOFF2 of a few
// hundred bytes can unpack to the 32 MiB a font may declare. Fonts past this
// total keep the default font, and one font unpacks at a time.
const MAX_REGISTERED_BYTES = 64 * 1024 * 1024;
let registeredBytes = 0;
let queue = Promise.resolve();

async function register(family: string, base64: string): Promise<void> {
  try {
    const bytes = base64ToBytes(base64);
    const sfnt = await toSfnt(bytes);
    if (registeredBytes + sfnt.length > MAX_REGISTERED_BYTES) return;
    registeredBytes += sfnt.length;
    // On demand: every export reaches this module (rasterize imports
    // svgPdfNode), and only a PDF build should load the engine.
    const { loadPdfEngine } = await import("./pdfEngine");
    const engine = await loadPdfEngine();
    engine.addVirtualFileSystem({ [family]: sfnt === bytes ? base64 : bytesToBase64(sfnt) });
    // Every style slot: the text asks for the face by name, and pdfmake rejects
    // a bold or italic lookup in a family that lacks that slot.
    engine.addFonts({
      [family]: { normal: family, bold: family, italics: family, bolditalics: family },
    });
  } catch {
    // Left unregistered, text in this font falls back to the default font.
  }
}

/** The family name SVG text uses to draw in the font with this base64 data. */
export function embeddedFontFamily(base64: string): string {
  let font = fonts.get(base64);
  if (font === undefined) {
    const family = `glyph-embedded-${fonts.size}`;
    queue = queue.then(() => register(family, base64));
    font = { family, ready: queue };
    fonts.set(base64, font);
  }
  return font.family;
}

export async function embeddedFontsReady(): Promise<void> {
  await Promise.all(Array.from(fonts.values(), (font) => font.ready));
}
