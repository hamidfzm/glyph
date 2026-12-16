import { describe, expect, it } from "vitest";
import { EDITOR_MODE } from "@/lib/settings";
import { makeFileState } from "@/lib/tabs";
import {
  dropPluginViews,
  emptyHistory,
  locationOf,
  MAX_HISTORY,
  type NavigationHistory,
  type NavigationLocation,
  pushLocation,
  repointPaths,
  sameTab,
  stepBack,
  stepForward,
} from "./navigationHistory";

const note = (path: string, heading?: string): NavigationLocation => ({
  kind: "file",
  path,
  heading,
});

const view = (name: string): NavigationLocation => ({ kind: "plugin", path: "/ws", view: name });

function build(...locations: NavigationLocation[]): NavigationHistory {
  return locations.reduce((h, l) => pushLocation(h, l), emptyHistory());
}

describe("pushLocation", () => {
  it("appends a new location and points at it", () => {
    const h = build(note("/a.md"), note("/b.md"));
    expect(h.entries.map((e) => e.path)).toEqual(["/a.md", "/b.md"]);
    expect(h.index).toBe(1);
  });

  it("changes nothing when the location is already current", () => {
    const h = build(note("/a.md"));
    expect(pushLocation(h, note("/a.md"), 40)).toEqual(h);
  });

  it("treats a different heading on the same file as a new location", () => {
    const h = build(note("/a.md"), note("/a.md", "intro"));
    expect(h.entries).toHaveLength(2);
    expect(pushLocation(h, note("/a.md", "intro"))).toEqual(h);
  });

  it("stamps where the current entry was left when told", () => {
    const h = pushLocation(build(note("/a.md")), note("/a.md", "intro"), 320);
    expect(h.entries[0].scrollTop).toBe(320);
    expect(h.entries[1].scrollTop).toBe(0);
  });

  it("keeps the current entry's stamp when the leaving position is unknown", () => {
    const stamped = pushLocation(build(note("/a.md")), note("/a.md", "intro"), 320);
    const h = pushLocation(stepBack(stamped, 0)!, note("/b.md"));
    expect(h.entries[0].scrollTop).toBe(320);
  });

  it("drops forward entries after going back", () => {
    const back = stepBack(build(note("/a.md"), note("/b.md"), note("/c.md")), 0)!;
    const h = pushLocation(back, note("/d.md"));
    expect(h.entries.map((e) => e.path)).toEqual(["/a.md", "/b.md", "/d.md"]);
    expect(h.index).toBe(2);
  });

  it("caps the stack, dropping the oldest first", () => {
    const many = Array.from({ length: MAX_HISTORY + 5 }, (_, i) => note(`/${i}.md`));
    const h = build(...many);
    expect(h.entries).toHaveLength(MAX_HISTORY);
    expect(h.entries[0].path).toBe("/5.md");
    expect(h.index).toBe(MAX_HISTORY - 1);
  });

  it("records plugin tabs by workspace root and view", () => {
    const h = build(view("p/graph"), view("p/board"));
    expect(h.entries).toEqual([
      { kind: "plugin", path: "/ws", view: "p/graph", scrollTop: 0 },
      { kind: "plugin", path: "/ws", view: "p/board", scrollTop: 0 },
    ]);
  });
});

describe("sameTab", () => {
  it("tells two plugin tabs of one workspace apart by their view", () => {
    expect(sameTab(view("p/graph"), view("p/graph"))).toBe(true);
    expect(sameTab(view("p/graph"), view("p/board"))).toBe(false);
    expect(sameTab(note("/ws"), view("p/graph"))).toBe(false);
  });
});

describe("dropPluginViews", () => {
  const keep =
    (...views: string[]) =>
    (name: string) =>
      views.includes(name);

  it("returns the same history when every view is still registered", () => {
    const h = build(note("/a.md"), view("p/graph"));
    expect(dropPluginViews(h, keep("p/graph"))).toBe(h);
  });

  it("drops the entries of a view that is gone and keeps the rest in order", () => {
    const h = build(note("/a.md"), view("p/graph"), view("p/board"), note("/b.md"));
    const dropped = dropPluginViews(h, keep("p/board"));
    expect(dropped.entries.map((e) => e.view ?? e.path)).toEqual(["/a.md", "p/board", "/b.md"]);
    expect(dropped.index).toBe(2);
  });

  it("moves the cursor back to the nearest entry left when its own entry goes", () => {
    const h = stepBack(build(note("/a.md"), view("p/graph"), note("/b.md")), 0)!;
    const dropped = dropPluginViews(h, keep());
    expect(dropped.entries.map((e) => e.path)).toEqual(["/a.md", "/b.md"]);
    expect(dropped.index).toBe(0);
  });

  it("lands on the first entry left when nothing before the cursor survives", () => {
    const h = stepBack(build(view("p/graph"), note("/a.md")), 0)!;
    expect(dropPluginViews(h, keep())).toEqual({
      entries: [{ kind: "file", path: "/a.md", heading: undefined, scrollTop: 0 }],
      index: 0,
    });
  });

  it("makes one entry of two visits with only the gone view between them", () => {
    const h = build(note("/a.md"), view("p/graph"), note("/a.md"), note("/b.md"));
    const dropped = dropPluginViews(stepBack(h, 0)!, keep());
    expect(dropped.entries.map((e) => e.path)).toEqual(["/a.md", "/b.md"]);
    expect(dropped.index).toBe(0);
    expect(stepBack(dropped, 0)).toBeNull();
  });

  it("empties a history that held nothing else", () => {
    expect(dropPluginViews(build(view("p/graph")), keep())).toEqual(emptyHistory());
  });
});

describe("stepBack / stepForward", () => {
  it("moves the cursor without changing the entries", () => {
    const h = build(note("/a.md"), note("/b.md"));
    const back = stepBack(h, 0)!;
    expect(back.index).toBe(0);
    expect(back.entries.map((e) => e.path)).toEqual(["/a.md", "/b.md"]);
    expect(stepForward(back, 0)!.index).toBe(1);
  });

  it("stamps the entry being left", () => {
    const h = build(note("/a.md"), note("/b.md"));
    const back = stepBack(h, 150)!;
    expect(back.entries[1].scrollTop).toBe(150);
    const forward = stepForward(back, 75)!;
    expect(forward.entries[0].scrollTop).toBe(75);
  });

  it("returns null at either end and on an empty history", () => {
    const h = build(note("/a.md"), note("/b.md"));
    expect(stepForward(h, 0)).toBeNull();
    expect(stepBack(stepBack(h, 0)!, 0)).toBeNull();
    expect(stepBack(emptyHistory(), 0)).toBeNull();
    expect(stepForward(emptyHistory(), 0)).toBeNull();
  });
});

describe("repointPaths", () => {
  it("moves file entries at or under the old path and leaves the rest", () => {
    const h = build(
      note("/ws/a.md"),
      note("/ws/dir/b.md", "h1"),
      note("/other.md"),
      view("p/graph"),
    );
    const moved = repointPaths(h, "/ws/dir", "/ws/renamed");
    expect(moved.entries.map((e) => e.path)).toEqual([
      "/ws/a.md",
      "/ws/renamed/b.md",
      "/other.md",
      "/ws",
    ]);
    expect(moved.entries[1].heading).toBe("h1");
    expect(moved.index).toBe(h.index);
  });

  it("renames a single file entry", () => {
    const h = build(note("/ws/a.md"), note("/ws/b.md"));
    const moved = repointPaths(h, "/ws/a.md", "/ws/c.md");
    expect(moved.entries.map((e) => e.path)).toEqual(["/ws/c.md", "/ws/b.md"]);
  });
});

describe("locationOf", () => {
  it("maps a file tab to its path and a plugin tab to its workspace and view", () => {
    const file = { id: "a", kind: "file" as const, file: makeFileState("/a.md", EDITOR_MODE.view) };
    expect(locationOf(file)).toEqual({ kind: "file", path: "/a.md" });
    expect(
      locationOf({ id: "g", kind: "plugin", view: "p/graph", root: "/ws", file: null }),
    ).toEqual({ kind: "plugin", path: "/ws", view: "p/graph" });
  });

  it("has no location for an unsaved buffer", () => {
    const untitled = {
      id: "u",
      kind: "file" as const,
      file: { ...makeFileState("Untitled-1", EDITOR_MODE.edit), virtual: true },
    };
    expect(locationOf(untitled)).toBeNull();
  });
});
