import { hasExtension } from "@/lib/extensionConfig";
import type { Disposer } from "./disposer";
import { normalizeExtension, registerFileType } from "./fileTypes";
import { createRegistry } from "./registry";
import type { DocumentViewEntry } from "./types";

// Module-level beside the file types each view also registers.
export const documentViews = createRegistry<DocumentViewEntry>();

/**
 * Add a view of a document type. It is also a file type, which is what makes
 * its files open, list in the tree, and show as source. Throws, adding
 * nothing, for a malformed view or an extension the app has a viewer for.
 */
export function registerDocumentView(view: DocumentViewEntry): Disposer {
  const { id, extensions, language, title, mount, exports } = view;
  if (typeof id !== "string" || typeof title !== "function" || typeof mount !== "function") {
    throw new Error("a document view needs an id, a title function, and a mount function");
  }
  if (exports && (typeof exports.page !== "function" || typeof exports.board !== "function")) {
    throw new Error("a document view's exports need a page function and a board function");
  }
  if (exports && !view.editable) {
    throw new Error("only an editable document view brings its own exports");
  }
  const removeFileType = registerFileType({ extensions, language });
  const removeView = documentViews.register({
    ...view,
    extensions: extensions.map(normalizeExtension),
  });
  return () => {
    removeView();
    removeFileType();
  };
}

/** Marks the element an editable view draws into. */
export const EDITABLE_VIEW_ATTRIBUTE = "data-editable-view";

/** The element the open editable view drew into, or null when none is mounted. */
export function editableViewElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[${EDITABLE_VIEW_ATTRIBUTE}] > *`);
}

const TYPING_FIELD = [
  "textarea",
  "[contenteditable]",
  "input:not([type=checkbox], [type=radio], [type=button], [type=range], [type=color])",
].join(", ");

/** Whether `target` is a text field in an editable view, which has an undo of its own. */
export function isEditableViewField(target: Element): boolean {
  return (
    target.closest(TYPING_FIELD) !== null && target.closest(`[${EDITABLE_VIEW_ATTRIBUTE}]`) !== null
  );
}

/**
 * Take the focus off a field in an editable view, so the plugin commits what
 * was typed there. Returns the field, or null when none had the focus.
 */
export function blurEditableView(): HTMLElement | null {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement)) return null;
  if (!focused.closest(`[${EDITABLE_VIEW_ATTRIBUTE}]`)) return null;
  focused.blur();
  return focused;
}

/** The view registered for `path`; the earliest registration wins, as for file types. */
export function documentViewFor(
  path: string,
  registered: readonly DocumentViewEntry[] = documentViews.list(),
): DocumentViewEntry | undefined {
  return registered.find((view) => hasExtension(path, view.extensions));
}
