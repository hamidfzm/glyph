import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { TVirtualFileSystem } from "pdfmake/interfaces";

const FACES = [
  "Roboto-Regular.ttf",
  "Roboto-Medium.ttf",
  "Roboto-Italic.ttf",
  "Roboto-MediumItalic.ttf",
];
const resolve = createRequire(import.meta.url).resolve;

// Stands in for `@/lib/export/pdfFonts` in tests that build real PDFs: happy-dom
// cannot fetch the bundled assets, so the same files come from disk, in the same shape.
export async function loadRobotoVfs(): Promise<TVirtualFileSystem> {
  return Object.fromEntries(
    FACES.map((name) => [
      name,
      { data: new Uint8Array(readFileSync(resolve(`pdfmake/build/fonts/Roboto/${name}`))) },
    ]),
  );
}
