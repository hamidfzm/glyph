import { afterEach, expect, it, vi } from "vitest";
import { createThemeChoice } from "@/web/themeChoice";

// No document arrives here, and loading the renderer takes seconds.
vi.mock("./renderPreview", () => ({ renderPreview: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  // The entry runs once per load of its module.
  vi.resetModules();
  localStorage.clear();
  document.body.replaceChildren();
  document.documentElement.classList.remove("dark");
});

// The web viewer shares this page's renderer; the switch and the stored theme are the viewer's own.
it.each([
  { system: "dark", stored: "light" },
  { system: "light", stored: "dark" },
])(
  "follows a $system system and draws no controls with $stored stored by the web viewer",
  async ({ system }) => {
    const query = { matches: system === "dark", addEventListener: vi.fn() };
    createThemeChoice(query).toggle();
    expect(localStorage.length).toBe(1);
    const matchMedia = vi
      .spyOn(window, "matchMedia")
      .mockReturnValue(query as unknown as MediaQueryList);
    const root = document.createElement("main");
    root.id = "preview";
    document.body.append(root);

    await import("./main");
    // Past the entry's own promises, so controls drawn once it is ready would show.
    await new Promise((resolve) => setTimeout(resolve));

    expect(matchMedia).toHaveBeenCalledWith("(prefers-color-scheme: dark)");
    expect(document.documentElement.classList.contains("dark")).toBe(query.matches);
    expect(document.querySelector("button, input")).toBeNull();
  },
);
