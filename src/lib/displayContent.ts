// What the text-consuming features see for the active document, derived from
// the file type. `displayContentFor` feeds word count, AI actions, and read
// aloud; `tocContentFor` feeds the outline.

import { contributionKey } from "./plugins/contributionKey";
import { documentViewFor } from "./plugins/documentViews";
import { fileTypes } from "./plugins/fileTypes";
import type { DocumentViewEntry, FileTypeContribution } from "./plugins/types";
import { isFencedDocument } from "./sourceDocuments";

function viewText(view: DocumentViewEntry, live: string): string | null {
  try {
    return view.toText?.(live) ?? null;
  } catch (err) {
    console.error(`Plugin document view ${contributionKey(view)} threw in toText():`, err);
    return null;
  }
}

/**
 * Markdown passes through as-is. Source documents (a `.d2` diagram, a
 * notebook's JSON, a plugin file type) are one block of source (D2's `#`
 * comments would otherwise read as headings), so they suppress: no word count,
 * read-aloud, AI text, or outline. A plugin's view can project the prose its
 * document carries instead, as a canvas does its cards.
 */
export function displayContentFor(
  path: string | undefined,
  live: string | null,
  registered: readonly FileTypeContribution[] = fileTypes.list(),
): string | null {
  if (!path) return live;
  const view = documentViewFor(path);
  if (view?.toText) return live ? viewText(view, live) : null;
  return isFencedDocument(path, registered) ? null : live;
}

/**
 * Outline entries navigate by scrolling the document to a heading. A plugin's
 * view has no heading scroll targets, so its outline stays empty even though
 * its projected text may contain headings.
 */
export function tocContentFor(path: string | undefined, display: string | null): string | null {
  return path && documentViewFor(path) ? null : display;
}
