import type { DarkSource } from "@/preview/startPreview";

const STORAGE_KEY = "glyph-view-theme";

export interface ThemeChoice extends DarkSource {
  /** Switch to the other theme, stop following the system, and keep the choice for later visits. */
  toggle(): void;
}

// Storage throws where the browser blocks it (a sandboxed frame, some private modes).
function storedChoice(): boolean | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark") return true;
    if (stored === "light") return false;
    return null;
  } catch {
    return null;
  }
}

function storeChoice(dark: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, dark ? "dark" : "light");
  } catch {
    // The choice still holds for this visit.
  }
}

/**
 * Whether the page is dark: the system's preference until the reader switches,
 * then theirs, on this visit and later ones.
 */
// ponytail: the page paints in the system's theme until this module runs; a blocking script in the head if that flash matters.
export function createThemeChoice(system: DarkSource): ThemeChoice {
  let chosen = storedChoice();
  const listeners: (() => void)[] = [];
  const notify = () => {
    for (const listener of listeners) listener();
  };
  system.addEventListener("change", () => {
    if (chosen === null) notify();
  });
  return {
    get matches() {
      return chosen ?? system.matches;
    },
    addEventListener(_type, listener) {
      listeners.push(listener);
    },
    toggle() {
      chosen = !(chosen ?? system.matches);
      storeChoice(chosen);
      notify();
    },
  };
}
