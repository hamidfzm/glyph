/** Give focus back to what had it, which was the page itself when nothing did. */
export function restoreFocus(target: HTMLElement): void {
  if (target === document.body) (document.activeElement as HTMLElement | null)?.blur();
  else target.focus({ preventScroll: true });
}
