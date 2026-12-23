import { documentScroller } from "./scrollToHeading";

/** Marks the element a plugin's document view draws into, in the app and in an export. */
export const DOCUMENT_VIEW_CLASS = "glyph-document-view";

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
