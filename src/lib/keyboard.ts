export const KEYBOARD_EVENT = {
  KeyDown: "keydown",
} as const;

const MODIFIERS = ["Alt", "Control", "Meta", "Shift", "AltGraph"];

/** Keys that are not the page's to hold back: a modifier pressed on its own, and
 *  the window's Alt+F4 and Alt+Space. */
export function isSystemKey(e: KeyboardEvent): boolean {
  return MODIFIERS.includes(e.key) || (e.altKey && (e.key === "F4" || e.key === " "));
}
