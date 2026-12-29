import { afterEach, describe, expect, it, vi } from "vitest";
import { contributionTitle } from "./contributionKey";

const board = (title: () => string) => ({ pluginId: "notes", id: "board", title });

afterEach(() => vi.restoreAllMocks());

describe("contributionTitle", () => {
  it("reads the title each time", () => {
    let name = "Board";
    const view = board(() => name);
    expect(contributionTitle(view)).toBe("Board");
    name = "Tablero";
    expect(contributionTitle(view)).toBe("Tablero");
  });

  it("falls back to the id and reports it when the title throws", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const view = board(() => {
      throw new Error("no strings yet");
    });
    expect(contributionTitle(view)).toBe("board");
    expect(error).toHaveBeenCalledWith(
      "Plugin contribution notes/board threw in title():",
      expect.any(Error),
    );
  });

  it("shows a title that is not a string as text", () => {
    expect(contributionTitle(board(() => 7 as unknown as string))).toBe("7");
  });
});
