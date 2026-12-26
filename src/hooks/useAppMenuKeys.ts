import { useEffect } from "react";
import { isSystemKey, KEYBOARD_EVENT } from "@/lib/keyboard";
import { OPEN_MODAL } from "@/lib/openModal";

interface UseAppMenuKeysOptions {
  isEnabled: boolean;
  isOpen: boolean;
  open: () => void;
  close: () => void;
}

// Every menu hangs off the body: a right-click menu in a portal of its own, the
// editor's two directly. A document can name a role or a class, but never be there.
const OPEN_MENU =
  'body > div > [role="menu"][aria-orientation], body > .cm-editor-menu, body > .spellcheck-menu';

/** Opens and closes the app menu with F10, and with Alt pressed and released
 *  on its own, as a menu bar does. Alt held for a shortcut, a click or a scroll
 *  is not on its own, and neither is the Alt of an Alt+Tab. */
export function useAppMenuKeys({ isEnabled, isOpen, open, close }: UseAppMenuKeysOptions): void {
  useEffect(() => {
    if (!isEnabled) return;
    let isAltAlone = false;

    const toggle = () => {
      if (isOpen) close();
      // A dialog holds the focus, and the menu would act on what is behind it.
      // Only one menu is open at a time.
      else if (!document.querySelector(`${OPEN_MODAL}, ${OPEN_MENU}`)) open();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      const hasOtherModifier = e.ctrlKey || e.shiftKey || e.metaKey;
      // AltGraph has a key name of its own.
      isAltAlone = e.key === "Alt" && !hasOtherModifier && (isAltAlone || !e.repeat);
      if (e.key === "F10" && !hasOtherModifier && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) toggle();
        return;
      }
      // The menu loads on its first opening. Until it can take the keys they are
      // meant for it, not for the document that still has the focus.
      if (!isOpen || isSystemKey(e) || document.querySelector(OPEN_MENU)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") close();
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key !== "Alt" || !isAltAlone) return;
      isAltAlone = false;
      // Or the system opens the window's own menu for it.
      e.preventDefault();
      toggle();
    };
    const handleInterrupt = () => {
      isAltAlone = false;
    };

    const interruptions = ["pointerdown", "wheel", "blur"];
    window.addEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    for (const type of interruptions) window.addEventListener(type, handleInterrupt, true);
    return () => {
      window.removeEventListener(KEYBOARD_EVENT.KeyDown, handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      for (const type of interruptions) window.removeEventListener(type, handleInterrupt, true);
    };
  }, [isEnabled, isOpen, open, close]);
}
