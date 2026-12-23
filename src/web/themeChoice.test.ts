import { describe, expect, it, vi } from "vitest";
import { createThemeChoice } from "./themeChoice";

function system(matches: boolean) {
  const listeners: (() => void)[] = [];
  return {
    source: {
      get matches() {
        return matches;
      },
      addEventListener: (_type: "change", listener: () => void) => {
        listeners.push(listener);
      },
    },
    flip() {
      matches = !matches;
      for (const listener of listeners) listener();
    },
  };
}

describe("createThemeChoice", () => {
  it("follows the system until the reader switches", () => {
    const os = system(false);
    const theme = createThemeChoice(os.source);
    const changed = vi.fn();
    theme.addEventListener("change", changed);

    expect(theme.matches).toBe(false);
    os.flip();
    expect(theme.matches).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("switches to the other theme and tells its listeners", () => {
    const theme = createThemeChoice(system(true).source);
    const changed = vi.fn();
    theme.addEventListener("change", changed);

    theme.toggle();
    expect(theme.matches).toBe(false);
    theme.toggle();
    expect(theme.matches).toBe(true);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("keeps the reader's choice when the system changes afterwards", () => {
    const os = system(false);
    const theme = createThemeChoice(os.source);
    const changed = vi.fn();
    theme.toggle();
    theme.addEventListener("change", changed);

    os.flip();
    os.flip();
    expect(theme.matches).toBe(true);
    expect(changed).not.toHaveBeenCalled();
  });
});
