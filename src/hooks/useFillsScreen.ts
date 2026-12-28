import { useSyncExternalStore } from "react";

const subscribe = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};

// Measured, because the window library's own flag misses a fullscreen that the
// desktop, not Glyph, put the window in.
const fillsScreen = () =>
  window.outerWidth >= window.screen.width && window.outerHeight >= window.screen.height;

/** Whether the window covers its whole screen, as a fullscreen one does. */
export function useFillsScreen(): boolean {
  return useSyncExternalStore(subscribe, fillsScreen);
}
