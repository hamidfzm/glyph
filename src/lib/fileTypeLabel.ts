import { extensionOf } from "@/lib/extensionConfig";
import { isMarkdownFile } from "@/lib/markdownExtensions";

/** The kind of file the status bar names: "Markdown" for a note, otherwise the
 *  extension in capitals, or null for a file without one. */
export function fileTypeLabel(path: string): string | null {
  if (isMarkdownFile(path)) return "Markdown";
  return extensionOf(path)?.toUpperCase() ?? null;
}
