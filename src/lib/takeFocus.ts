/** Moves focus to `target` for good: WebKit types at the caret, which a button leaves in the editor. */
export function moveFocus(target: HTMLElement | null | undefined): void {
  if ((document.activeElement as HTMLElement | null)?.isContentEditable) {
    getSelection()?.removeAllRanges();
  }
  target?.focus();
}

/**
 * Moves focus to `target`, inside an open dialog, and returns the function that
 * hands it back on close, unless something outside the dialog has taken it.
 */
export function takeFocus(target: HTMLElement | null | undefined): () => void {
  const previous = document.activeElement as HTMLElement | null;
  moveFocus(target);
  return () => {
    const active = document.activeElement;
    if (active === document.body || target?.closest('[aria-modal="true"]')?.contains(active)) {
      previous?.focus({ preventScroll: true });
    }
  };
}
