import italic from "pdfmake/build/fonts/Roboto/Roboto-Italic.ttf?url";
import medium from "pdfmake/build/fonts/Roboto/Roboto-Medium.ttf?url";
import mediumItalic from "pdfmake/build/fonts/Roboto/Roboto-MediumItalic.ttf?url";
import regular from "pdfmake/build/fonts/Roboto/Roboto-Regular.ttf?url";
import type { TVirtualFile, TVirtualFileSystem } from "pdfmake/interfaces";

const TRUETYPE = 0x00010000;

// pdfmake's default Roboto faces, shipped as app assets and read from its own origin.
const ROBOTO_FILES: Record<string, string> = {
  "Roboto-Regular.ttf": regular,
  "Roboto-Medium.ttf": medium,
  "Roboto-Italic.ttf": italic,
  "Roboto-MediumItalic.ttf": mediumItalic,
};

async function readFont(url: string): Promise<TVirtualFile> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read ${url}: ${response.status}`);
  const data = new Uint8Array(await response.arrayBuffer());
  // An empty or non-TrueType body fails the load here, so it is retried, not cached as the engine.
  if (data.length < 4 || new DataView(data.buffer).getUint32(0) !== TRUETYPE) {
    throw new Error(`${url} is not a TrueType font`);
  }
  return { data };
}

/** The Roboto files as pdfmake's virtual file system. */
export async function loadRobotoVfs(): Promise<TVirtualFileSystem> {
  const files = Object.entries(ROBOTO_FILES);
  const contents = await Promise.all(files.map(([, url]) => readFont(url)));
  return Object.fromEntries(files.map(([name], index) => [name, contents[index]]));
}
