import { describe, expect, it } from "vitest";
import { relinked } from "@/test/tabsHarness";
import { unlistedStranded } from "./unlistedStranded";

const left = (newPath: string, stranded: Record<string, number>) =>
  relinked(newPath, {
    stranded: Object.entries(stranded).map(([path, links]) => ({ path, links })),
  });

describe("unlistedStranded", () => {
  it("is empty when the move broke the links its preview listed, or fewer", () => {
    const preview = left("/w/new", { "/w/a.md": 2, "/w/old/b.md": 1, "/w/older.md": 1 });
    const done = left("/w/new", { "/w/a.md": 1, "/w/new/b.md": 1, "/w/older.md": 1 });
    expect(unlistedStranded(preview, done, "/w/old")).toEqual([]);
  });

  it("holds a file the preview did not list, and one with more links than it listed", () => {
    const preview = left("/w/new.md", { "/w/a.md": 1, "/w/b.md": 1, "/w/old.md": 1 });
    const done = left("/w/new.md", { "/w/a.md": 2, "/w/b.md": 1, "/w/c.md": 1, "/w/new.md": 1 });
    expect(unlistedStranded(preview, done, "/w/old.md")).toEqual([
      { path: "/w/a.md", links: 2 },
      { path: "/w/c.md", links: 1 },
    ]);
  });
});
