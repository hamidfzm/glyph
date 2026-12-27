import { useCallback, useEffect, useMemo, useState } from "react";
import { KEYBOARD_EVENT } from "@/lib/keyboard";

export interface FocusMode {
  /** True while everything but the document is hidden. */
  active: boolean;
  toggle: () => void;
  leave: () => void;
}

// Anything that closes on Escape. One that is closing is inert already, itself
// or through its wrapper, and an SVG with the role is a drawing in the document.
export const hasOpenDialog = (selector = '[role="dialog"]:not(svg)') =>
  [...document.querySelectorAll(selector)].some((dialog) => !dialog.closest("[inert]"));

/**
 * Focus mode, for as long as the window is open: it is not a setting, because
 * settings follow the reader to their other machines. It ends with its command,
 * with Escape when nothing else takes the key, and with the last document.
 */
export function useFocusMode(hasDocument: boolean): FocusMode {
  const [on, setOn] = useState(false);
  const active = on && hasDocument;
  const toggle = useCallback(() => setOn(!active && hasDocument), [active, hasDocument]);
  const leave = useCallback(() => setOn(false), []);

  // Or the next document to open would open in focus mode.
  useEffect(() => {
    if (!hasDocument) setOn(false);
  }, [hasDocument]);

  useEffect(() => {
    if (!active) return;
    // Asked before any handler runs: a dialog that closes on this very key is
    // gone by the time the event has bubbled up here.
    let isDialogOpen = false;
    const handleCapture = () => {
      isDialogOpen = hasOpenDialog();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      // A repeat is the same press that may have just closed a dialog.
      if (event.key !== "Escape" || event.repeat || event.isComposing) return;
      if (!event.defaultPrevented && !isDialogOpen) leave();
    };
    window.addEventListener(KEYBOARD_EVENT.KeyDown, handleCapture, true);
    window.addEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown);
    return () => {
      window.removeEventListener(KEYBOARD_EVENT.KeyDown, handleCapture, true);
      window.removeEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown);
    };
  }, [active, leave]);

  return useMemo(() => ({ active, toggle, leave }), [active, toggle, leave]);
}
