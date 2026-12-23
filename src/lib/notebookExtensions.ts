import { isCanvasFile } from "./canvasExtensions";
import { hasExtension, NOTEBOOK_EXTENSIONS } from "./extensionConfig";
import { isMarkdownFile } from "./markdownExtensions";
import { isSourceDocument } from "./sourceDocuments";

export function isNotebookFile(path: string): boolean {
  return hasExtension(path, NOTEBOOK_EXTENSIONS);
}

/** Any document Glyph can open: markdown, a canvas, or a source document (a notebook is one). */
export function isSupportedFile(path: string): boolean {
  return isMarkdownFile(path) || isCanvasFile(path) || isSourceDocument(path);
}
