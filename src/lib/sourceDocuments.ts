// Source documents: files whose whole body is the source of one fenced block,
// such as a `.d2` diagram. They open in the viewer and render as that block, so
// the renderer comes from whichever plugin claims the extension.

import {
  CANVAS_EXTENSIONS,
  extensionOf,
  hasExtension,
  NOTEBOOK_EXTENSIONS,
} from "@/lib/extensionConfig";
import { documentViewFor } from "@/lib/plugins/documentViews";
import {
  BUILT_IN_EXTENSIONS,
  DELEGATED_EXTENSIONS,
  fileTypeFor,
  fileTypes,
} from "@/lib/plugins/fileTypes";
import type { FileTypeContribution } from "@/lib/plugins/types";

/**
 * A plugin file type, or one the app itself opens (`.d2`, `.ipynb`, `.canvas`), which
 * stays openable while the plugin that renders it is off.
 */
export function isSourceDocument(
  path: string,
  registered: readonly FileTypeContribution[] = fileTypes.list(),
): boolean {
  return hasExtension(path, DELEGATED_EXTENSIONS) || fileTypeFor(path, registered) !== undefined;
}

/**
 * Whether `path` renders fenced: a source document, or a file whose extension
 * none of Glyph's own viewers handles (a plugin file type whose plugin is now
 * off), which must never render as markdown. Paths with no extension (an
 * untitled document, an Android `content://` id) are left alone.
 */
export function isFencedDocument(
  path: string,
  registered: readonly FileTypeContribution[] = fileTypes.list(),
): boolean {
  if (isSourceDocument(path, registered)) return true;
  const ext = extensionOf(path);
  return ext !== null && !BUILT_IN_EXTENSIONS.has(ext);
}

/** The language a fenced document's source is tagged with; empty shows it plain. */
export function sourceLanguage(
  path: string,
  registered: readonly FileTypeContribution[] = fileTypes.list(),
): string {
  // Whatever plugin claimed one as a file type, both are JSON.
  if (hasExtension(path, [...NOTEBOOK_EXTENSIONS, ...CANVAS_EXTENSIONS])) return "json";
  return documentViewFor(path)?.language ?? fileTypeFor(path, registered)?.language ?? "";
}

function longestBacktickRun(text: string): number {
  let longest = 0;
  let run = 0;
  for (const char of text) {
    run = char === "`" ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}

/**
 * A source document's body as one fenced block tagged `language` (untagged
 * shows plain source). The fence is longer than any backtick run in the body
 * so the body cannot close it.
 */
export function fenceSource(source: string, language: string): string {
  const fence = "`".repeat(Math.max(3, longestBacktickRun(source) + 1));
  return [`${fence}${language}`, source.trimEnd(), fence, ""].join("\n");
}
