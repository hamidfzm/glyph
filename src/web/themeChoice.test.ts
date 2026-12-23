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
    localStorage.clear();

    createThemeChoice(system(true).source).toggle();
    expect(createThemeChoice(system(true).source).matches).toBe(false);
  });

  it("follows the system again once the reader switches back to its theme", () => {
    const os = system(false);
    const theme = createThemeChoice(os.source);
    // The origin is shared with other pages, whose stored values are not the viewer's to remove.
    localStorage.setItem("neighbour", "kept");
    theme.toggle();
    theme.toggle();
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem("neighbour")).toBe("kept");
    localStorage.clear();

    const changed = vi.fn();
    theme.addEventListener("change", changed);
    os.flip();
    expect(theme.matches).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(createThemeChoice(system(true).source).matches).toBe(true);
  });

  it("compares with the system's theme as it is now, not as it was at the first press", () => {
    const os = system(false);
    const theme = createThemeChoice(os.source);
    theme.toggle();
    os.flip();

    theme.toggle();
    expect(theme.matches).toBe(false);
    expect(localStorage.length).toBe(1);

    theme.toggle();
    expect(theme.matches).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it("keeps a choice made on an earlier visit until the reader switches back", () => {
    createThemeChoice(system(false).source).toggle();

    const os = system(true);
    const theme = createThemeChoice(os.source);
    os.flip();
    expect(theme.matches).toBe(true);
    expect(localStorage.length).toBe(1);

    theme.toggle();
    expect(theme.matches).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it.each(["<script>", "DARK", "dark ", ""])(
    "follows the system when the stored value is %j, not a word it wrote",
    (foreign) => {
      createThemeChoice(system(false).source).toggle();
      const key = localStorage.key(0) as string;
      localStorage.setItem(key, foreign);

      expect(createThemeChoice(system(false).source).matches).toBe(false);
      expect(createThemeChoice(system(true).source).matches).toBe(true);
    },
  );

  // A sandboxed frame throws on the property itself, before any method of it.
  it("still switches for the visit where the browser blocks storage", () => {
    const blocked = vi.spyOn(globalThis, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    const theme = createThemeChoice(system(false).source);
    const changed = vi.fn();
    theme.addEventListener("change", changed);
    expect(theme.matches).toBe(false);
    theme.toggle();
    expect(theme.matches).toBe(true);
    theme.toggle();
    expect(theme.matches).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(blocked).toHaveBeenCalledTimes(3);
  });
});
