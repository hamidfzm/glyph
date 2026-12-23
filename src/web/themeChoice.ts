import type { DarkSource } from "@/preview/startPreview";

export interface ThemeChoice extends DarkSource {
  /** Switch to the other theme, and stop following the system. */
  toggle(): void;
}

/**
 * Whether the page is dark: the system's preference until the reader switches,
 * then theirs.
 */
// ponytail: the choice lasts for the visit; keep it in localStorage if readers ask for it to stick.
export function createThemeChoice(system: DarkSource): ThemeChoice {
  let chosen: boolean | null = null;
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
      notify();
    },
  };
}
