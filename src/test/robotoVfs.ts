import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import pdfMake from "pdfmake/build/pdfmake";
import type { TVirtualFileSystem } from "pdfmake/interfaces";

const resolve = createRequire(import.meta.url).resolve;

/** A Roboto face pdfmake ships, as it sits on disk. */
export function robotoFace(name: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(resolve(`pdfmake/build/fonts/Roboto/${name}`)));
}

// Stands in for `@/lib/export/pdfFonts` in tests that build real PDFs: happy-dom
// cannot fetch the bundled assets, so the same files come from disk, in the same shape.
export async function loadRobotoVfs(): Promise<TVirtualFileSystem> {
  return Object.fromEntries(
    Object.values(pdfMake.fonts.Roboto).map((name) => [name, { data: robotoFace(name) }]),
  );
}
