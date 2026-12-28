export const KEYBOARD_EVENT = {
  KeyDown: "keydown",
} as const;

/** An Enter still held down from what came before must not press the control
 *  that has just been given the focus. */
export function ignoreHeldEnter(e: Pick<KeyboardEvent, "key" | "repeat" | "preventDefault">) {
  if (e.key === "Enter" && e.repeat) e.preventDefault();
}

/** Drops what a key still held down goes on sending, until the next press. */
export function dropHeldKey() {
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) {
      e.preventDefault();
      e.stopPropagation();
    } else {
      window.removeEventListener("keydown", handleKeyDown, true);
    }
  };
  window.addEventListener("keydown", handleKeyDown, true);
}
