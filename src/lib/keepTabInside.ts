import type { KeyboardEvent } from "react";

const CONTROLS = "a[href], button, input, select, textarea, summary, iframe, [tabindex]";

/** For the `onKeyDown` of an open dialog whose first and last stops are the
 *  app's own controls: Tab goes around them. */
export function keepTabInside(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab" || e.defaultPrevented) return;
  const dialog = e.currentTarget;
  const stops = Array.from(dialog.querySelectorAll<HTMLElement>(CONTROLS)).filter(
    (el) => el.tabIndex >= 0 && !el.matches(":disabled"),
  );
  if (e.shiftKey) stops.reverse();
  const active = document.activeElement;
  const leaves = active === stops.at(-1) || (e.shiftKey && active === dialog);
  if (!leaves) return;
  e.preventDefault();
  for (const stop of stops) {
    stop.focus();
    // A hidden one takes no focus.
    if (document.activeElement === stop) return;
  }
}
