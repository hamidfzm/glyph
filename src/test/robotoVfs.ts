import vfs from "pdfmake/build/vfs_fonts";
import type { TVirtualFileSystem } from "pdfmake/interfaces";

// Stands in for `@/lib/export/pdfFonts` in tests that build real PDFs: happy-dom
// cannot read the bundled font assets, so pdfmake's own base64 copies serve.
export async function loadRobotoVfs(): Promise<TVirtualFileSystem> {
  return vfs;
}
