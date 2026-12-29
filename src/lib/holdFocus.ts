import { isEditableTarget } from "./editableTarget";

export interface HeldFocus {
  /** What had the focus, which was the page itself when nothing did. */
  trigger: HTMLElement;
  restoreFocus: () => void;
}

/** Take the focus from what has it, until `restoreFocus` gives it back. */
export function holdFocus(): HeldFocus {
  const trigger = document.activeElement as HTMLElement;
  // WebKit drops text selected in the page once the focus moves. A field keeps
  // its own, and so does the editor, whose place typing goes on from.
  const selection = document.getSelection();
  const isOwnSelection = isEditableTarget(trigger) || !selection || selection.isCollapsed;
  let range = isOwnSelection ? null : selection.getRangeAt(0).cloneRange();

  // A field that finishes when it is left, such as a rename, is not being left:
  // React hears of a blur through focusout.
  const keepQuiet = (e: Event) => e.stopPropagation();
  window.addEventListener("focusout", keepQuiet, true);
  trigger.blur();
  window.removeEventListener("focusout", keepQuiet, true);

  const scroller = trigger.closest(".cm-scroller");
  const restoreFocus = () => {
    const top = scroller?.scrollTop ?? 0;
    if (trigger === document.body) (document.activeElement as HTMLElement | null)?.blur();
    else trigger.focus({ preventScroll: true });
    // WebKitGTK scrolls to a long selection all the same.
    if (scroller) scroller.scrollTop = top;
    if (!range) return;
    selection?.removeAllRanges();
    selection?.addRange(range);
    // Once: the command that runs next may select something else.
    range = null;
  };
  return { trigger, restoreFocus };
}
