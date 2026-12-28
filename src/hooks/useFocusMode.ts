import { useCallback, useEffect, useMemo, useState } from "react";
import { isAppCovered } from "@/lib/appCover";
import { KEYBOARD_EVENT } from "@/lib/keyboard";
import { hasOpenDialog } from "@/lib/openModal";

export interface FocusMode {
  /** True while everything but the document is hidden. */
  active: boolean;
  toggle: () => void;
  leave: () => void;
}

/**
 * Focus mode, for as long as the window is open: it is not a setting, because
 * settings follow the reader to their other machines. It ends with its command,
 * with Escape when nothing else takes the key, and with the last document.
 */
export function useFocusMode(hasDocument: boolean): FocusMode {
  const [on, setOn] = useState(false);
  const active = on && hasDocument;
  // Not under a dialog: the command that asks for it does nothing there either.
  const change = useCallback((next: boolean) => {
    if (!isAppCovered()) setOn(next);
  }, []);
  const toggle = useCallback(() => change(!active && hasDocument), [change, active, hasDocument]);
  const leave = useCallback(() => change(false), [change]);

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
