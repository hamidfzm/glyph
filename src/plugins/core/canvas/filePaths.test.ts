import { describe, expect, it } from "vitest";
import { basename, workspaceFile } from "./filePaths";

describe("basename", () => {
  it.each(["a/b.md", "a\\b.md", "b.md"])("takes the last part of %s", (path) => {
    expect(basename(path)).toBe("b.md");
  });
});

describe("workspaceFile", () => {
  it.each([
    ["beside the canvas", "todo.md", "boards/todo.md"],
    ["above it", "../notes/todo.md", "notes/todo.md"],
    ["at a heading", "todo.md#Later", "boards/todo.md"],
    ["with doubled separators and dots", ".//sub/./todo.md", "boards/sub/todo.md"],
  ])("finds a file %s", (_, file, found) => {
    expect(workspaceFile(file, "/ws/boards/plan.canvas", "/ws")).toBe(found);
    expect(workspaceFile(file, "C:\\ws\\boards\\plan.canvas", "C:\\ws")).toBe(found);
  });

  it.each([
    ["the file climbs out", "../../secret.md", "/ws/boards/plan.canvas", "/ws"],
    ["the file is the workspace itself", "..", "/ws/boards/plan.canvas", "/ws"],
    ["its name reads as a drive", "../a:b.md", "/ws/boards/plan.canvas", "/ws"],
    ["the canvas is outside", "todo.md", "/ws-other/plan.canvas", "/ws"],
    ["no workspace is open", "todo.md", "/ws/plan.canvas", null],
  ])("finds none when %s", (_, file, canvas, root) => {
    expect(workspaceFile(file, canvas, root)).toBeNull();
  });
});
