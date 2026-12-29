/** Selects the dialogs that hold the focus. A closing palette stays mounted,
 *  inert, until its exit animation settles. */
export const OPEN_MODAL = '[aria-modal="true"]:not([inert])';

// Anything that closes on Escape. One that is closing is inert already, itself
// or through its wrapper, and an SVG with the role is a drawing in the document.
export const hasOpenDialog = () =>
  [...document.querySelectorAll('[role="dialog"]:not(svg)')].some(
    (dialog) => !dialog.closest("[inert]"),
  );
