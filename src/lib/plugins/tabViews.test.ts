import { afterEach, describe, expect, it, vi } from "vitest";
import { findTabView, openPluginTabView, setPluginTabOpener, tabViewTitle } from "./tabViews";
import type { TabViewEntry } from "./types";

function tabView(overrides: Partial<TabViewEntry> = {}): TabViewEntry {
  return { pluginId: "notes", id: "board", title: () => "Board", mount: () => {}, ...overrides };
}

afterEach(() => {
  setPluginTabOpener(null);
  vi.restoreAllMocks();
});

describe("openPluginTabView", () => {
  it("hands the view key to the opener the app registered", () => {
    const open = vi.fn();
    setPluginTabOpener(open);
    openPluginTabView("notes/board");
    expect(open).toHaveBeenCalledExactlyOnceWith("notes/board");
  });

  it("does nothing while no opener is registered", () => {
    const open = vi.fn();
    setPluginTabOpener(open);
    setPluginTabOpener(null);
    openPluginTabView("notes/board");
    expect(open).not.toHaveBeenCalled();
  });
});

describe("findTabView", () => {
  it("finds a view by its plugin and its id", () => {
    const board = tabView();
    const other = tabView({ pluginId: "slides" });
    expect(findTabView([other, board], "notes/board")).toBe(board);
    expect(findTabView([other, board], "slides/board")).toBe(other);
  });

  it("finds nothing for a key no view carries", () => {
    expect(findTabView([tabView()], "notes/graph")).toBeUndefined();
    expect(findTabView([], "notes/board")).toBeUndefined();
  });

  it("prefers the newest of two views under one key", () => {
    const old = tabView();
    const fresh = tabView();
    expect(findTabView([old, fresh], "notes/board")).toBe(fresh);
  });
});

describe("tabViewTitle", () => {
  it("reads the view's title each time", () => {
    let name = "Board";
    const view = tabView({ title: () => name });
    expect(tabViewTitle(view)).toBe("Board");
    name = "Tablero";
    expect(tabViewTitle(view)).toBe("Tablero");
  });

  it("falls back to the view id and reports it when the title throws", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const view = tabView({
      title: () => {
        throw new Error("no strings yet");
      },
    });
    expect(tabViewTitle(view)).toBe("board");
    expect(error).toHaveBeenCalledWith(
      "Plugin tab view notes/board threw in title():",
      expect.any(Error),
    );
  });

  it("shows a title that is not a string as text", () => {
    expect(tabViewTitle(tabView({ title: () => 7 as unknown as string }))).toBe("7");
  });
});
