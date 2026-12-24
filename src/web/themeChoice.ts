import type { DarkSource } from "@/preview/startPreview";

const STORAGE_KEY = "glyph-view-theme";

export interface ThemeChoice extends DarkSource {
  /** Switch to the other theme: kept for later visits, unless it is the system's own, which is followed again. */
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

function storeChoice(dark: boolean | null) {
  try {
    if (dark === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, dark ? "dark" : "light");
  } catch {
    // The press still holds for this visit.
  }
}

/** Whether the page is dark: the system's theme, or the other one while the reader has picked it. */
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
      const dark = !(chosen ?? system.matches);
      chosen = dark === system.matches ? null : dark;
      storeChoice(chosen);
      notify();
    },
  };
}
