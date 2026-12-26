import { createContext, type RefObject, useContext } from "react";

export interface AppMenuContextValue {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  /** The mark on screen, which the menu opens under. */
  markRef: RefObject<HTMLButtonElement | null>;
}

/** The menu that opens from the Glyph mark. Null where the system supplies the
 *  menu bar and the title bar (macOS), and on mobile, which has neither. */
export const AppMenuContext = createContext<AppMenuContextValue | null>(null);

export function useAppMenu(): AppMenuContextValue | null {
  return useContext(AppMenuContext);
}

/** Marks a row as part of the title bar: Tauri lets its empty areas drag the
 *  window, and a double click there maximize it. Undefined where the system's
 *  own title bar does that. */
export function useTitleBarDrag(): "deep" | undefined {
  return useAppMenu() ? "deep" : undefined;
}
