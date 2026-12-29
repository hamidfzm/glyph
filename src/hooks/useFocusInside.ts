import { type RefObject, useLayoutEffect } from "react";
import { OPEN_MODAL } from "@/lib/openModal";
import { moveFocus } from "@/lib/takeFocus";

/**
 * Gives the focus back to a surface over the app when something behind it gets
 * the focus: Tab from a button that has just been disabled starts at the top of
 * the page, and in a plugin's overlay it is the plugin's and the browser's.
 * A prompt over both, or a popup outside the app's root, keeps the focus.
 */
export function useFocusInside(surface: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const handleFocus = ({ target }: FocusEvent) => {
      if (!(target instanceof Element) || !target.closest("body > #root")) return;
      if (surface.current && !target.closest(OPEN_MODAL)) moveFocus(surface.current);
    };
    window.addEventListener("focusin", handleFocus);
    return () => window.removeEventListener("focusin", handleFocus);
  }, [surface]);
}
