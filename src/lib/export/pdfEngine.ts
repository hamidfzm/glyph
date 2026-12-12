// Shared pdfmake bootstrap. Both PDF builders (document and canvas board) and the
// embedded-font registry go through this loader, so the Roboto files are read and
// registered once per session.

import pdfMake from "pdfmake/build/pdfmake";
import { loadRobotoVfs } from "./pdfFonts";

let engine: Promise<typeof pdfMake> | null = null;

export function loadPdfEngine(): Promise<typeof pdfMake> {
  engine ??= loadRobotoVfs()
    .then((vfs) => {
      pdfMake.addVirtualFileSystem(vfs);
      return pdfMake;
    })
    .catch((error: unknown) => {
      // Forgotten, so the next export tries again.
      engine = null;
      throw error;
    });
  return engine;
}
