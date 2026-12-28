import { createContext, type RefObject, useContext } from "react";

export interface AppMenuContextValue {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  /** The button in the title bar, which the menu opens under. */
  buttonRef: RefObject<HTMLButtonElement | null>;
}

/** The menu that opens from the title bar. Null where the system supplies the
 *  menu bar (macOS), and on mobile, which has none. */
export const AppMenuContext = createContext<AppMenuContextValue | null>(null);

export function useAppMenu(): AppMenuContextValue | null {
  return useContext(AppMenuContext);
}
