import { describe, expect, it } from "vitest";
import { fileTypeLabel } from "./fileTypeLabel";

describe("fileTypeLabel", () => {
  it.each([
    ["/notes/Sync engine.md", "Markdown"],
    ["/notes/Board.canvas", "CANVAS"],
    ["C:\\notes\\diagram.PNG", "PNG"],
    ["/notes/LICENSE", null],
  ])("names %s as %s", (path, label) => {
    expect(fileTypeLabel(path)).toBe(label);
  });
});
