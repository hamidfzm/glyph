import { dropHeldKey } from "./keyboard";

/** The editor the caret is in, which can outlast its focus. */
function caretEditor(): HTMLElement | null {
  const node = getSelection()?.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  return element?.closest<HTMLElement>("[contenteditable='true']") ?? null;
}

/**
 * Moves focus to `target`, and the caret out of an editor: WebKit types at the
 * caret, whatever has focus, and leaves it there when a button is clicked.
 */
export function moveFocus(target: HTMLElement | null | undefined): void {
  if (caretEditor()) getSelection()?.removeAllRanges();
  target?.focus();
}

/**
 * Moves focus to `target`, inside an open dialog, and returns the function that
 * hands it back on close, unless something outside the dialog has taken it.
 */
export function takeFocus(target: HTMLElement | null | undefined): () => void {
  if (!target) return () => {};
  const focused = document.activeElement as HTMLElement | null;
  const previous = focused === document.body ? caretEditor() : focused;
  moveFocus(target);
  return () => {
    const active = document.activeElement;
    if (active === document.body || target.closest('[aria-modal="true"]')?.contains(active)) {
      previous?.focus({ preventScroll: true });
      // The Enter that closed the dialog would go on to add lines to a document.
      dropHeldKey();
    }
  };
}
