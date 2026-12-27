/**
 * Whether a dialog or overlay other than the palette and the search panel is
 * open. One that is animating out sits in an inert wrapper. A document cannot
 * fake one: the sanitizer drops `aria-modal`.
 */
export function isCoveredByDialog(): boolean {
  const selector = ':not([inert]) > [aria-modal="true"]:not(.command-palette-overlay)';
  return document.querySelector(selector) !== null;
}
