import { documentScroller } from "./scrollToHeading";

/** Marks the element a plugin's document view draws into, in the app and in an export. */
export const DOCUMENT_VIEW_CLASS = "glyph-document-view";

/** What wraps an exported document; the last leaves the width to what an editable view exports. */
export type ExportBodyClass = "markdown-body" | typeof DOCUMENT_VIEW_CLASS | "glyph-view-page";

/**
 * The active document's rendered body, or null when none is mounted (an
 * editor-only tab, a canvas). Goes through the viewer's scroller: AI replies,
 * canvas cards, and plugin views render `.markdown-body` too.
 */
export function documentBody(): HTMLElement | null {
  const scroller = documentScroller();
  if (!scroller) return null;
  return scroller.querySelector<HTMLElement>(`.markdown-body, .${DOCUMENT_VIEW_CLASS}`);
}
