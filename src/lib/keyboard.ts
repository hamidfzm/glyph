export const KEYBOARD_EVENT = {
  KeyDown: "keydown",
} as const;

/** An Enter still held down from what came before must not press the control
 *  that has just been given the focus. */
export function ignoreHeldEnter(e: Pick<KeyboardEvent, "key" | "repeat" | "preventDefault">) {
  if (e.key === "Enter" && e.repeat) e.preventDefault();
}
