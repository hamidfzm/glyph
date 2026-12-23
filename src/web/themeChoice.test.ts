import { afterEach, describe, expect, it, vi } from "vitest";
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
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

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

  it("starts the next visit on the reader's choice, whatever the system says", () => {
    createThemeChoice(system(false).source).toggle();
    expect(createThemeChoice(system(false).source).matches).toBe(true);

    createThemeChoice(system(false).source).toggle();
    expect(createThemeChoice(system(true).source).matches).toBe(false);
  });

  it("follows the system when the stored value is not one it wrote", () => {
    createThemeChoice(system(false).source).toggle();
    const key = localStorage.key(0) as string;
    localStorage.setItem(key, "<script>");

    expect(createThemeChoice(system(false).source).matches).toBe(false);
    expect(createThemeChoice(system(true).source).matches).toBe(true);
  });

  it("still switches for the visit where the browser blocks storage", () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);

    const theme = createThemeChoice(system(false).source);
    expect(theme.matches).toBe(false);
    theme.toggle();
    expect(theme.matches).toBe(true);
  });
});
