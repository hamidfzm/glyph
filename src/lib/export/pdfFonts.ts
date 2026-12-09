import italic from "pdfmake/build/fonts/Roboto/Roboto-Italic.ttf?url";
import medium from "pdfmake/build/fonts/Roboto/Roboto-Medium.ttf?url";
import mediumItalic from "pdfmake/build/fonts/Roboto/Roboto-MediumItalic.ttf?url";
import regular from "pdfmake/build/fonts/Roboto/Roboto-Regular.ttf?url";
import type { TVirtualFile, TVirtualFileSystem } from "pdfmake/interfaces";

// The files pdfmake's default Roboto family names. They ship as assets of the app
// rather than as base64 inside the engine chunk, and are read from the app's own
// origin, so PDF export never goes to the network.
const ROBOTO_FILES: Record<string, string> = {
  "Roboto-Regular.ttf": regular,
  "Roboto-Medium.ttf": medium,
  "Roboto-Italic.ttf": italic,
  "Roboto-MediumItalic.ttf": mediumItalic,
};

async function readFont(url: string): Promise<TVirtualFile> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read ${url}: ${response.status}`);
  return { data: new Uint8Array(await response.arrayBuffer()) };
}

/** The Roboto files as pdfmake's virtual file system. */
export async function loadRobotoVfs(): Promise<TVirtualFileSystem> {
  const files = Object.entries(ROBOTO_FILES);
  const contents = await Promise.all(files.map(([, url]) => readFont(url)));
  return Object.fromEntries(files.map(([name], index) => [name, contents[index]]));
}
