import { describe, expect, it, onTestFinished, vi } from "vitest";
import { expectConsole } from "@/test/consoleGuard";
import { registerBoardView } from "@/test/fixtures/boardView";
import { displayContentFor, tocContentFor } from "./displayContent";

describe("displayContentFor", () => {
  it("passes markdown through unchanged", () => {
    expect(displayContentFor("/notes/a.md", "# Hi")).toBe("# Hi");
  });

  it("passes content through when there is no path", () => {
    expect(displayContentFor(undefined, "text")).toBe("text");
    expect(displayContentFor(undefined, null)).toBeNull();
  });

  it("suppresses notebooks entirely", () => {
    expect(displayContentFor("/nb/analysis.ipynb", '{"cells":[]}')).toBeNull();
  });

  it("suppresses D2 diagrams (fenced source is not prose)", () => {
    expect(displayContentFor("/d/arch.d2", "# a comment\na -> b")).toBeNull();
  });

  it("suppresses a canvas while no plugin draws it", () => {
    expect(displayContentFor("/b/board.canvas", "{}")).toBeNull();
  });

  it("yields what a plugin's view reads in its document", () => {
    const toText = vi.fn((text: string) => (text === "{}" ? null : text.toUpperCase()));
    onTestFinished(registerBoardView({ toText }));
    expect(displayContentFor("/b/board.canvas", "card")).toBe("CARD");
    expect(displayContentFor("/b/board.canvas", "{}")).toBeNull();
    toText.mockClear();
    expect(displayContentFor("/b/board.canvas", null)).toBeNull();
    expect(toText).not.toHaveBeenCalled();
  });

  it("yields nothing for a view that reads no text, or throws", () => {
    const remove = registerBoardView({ toText: undefined });
    expect(displayContentFor("/b/board.canvas", "card")).toBeNull();
    remove();

    expectConsole(/demo\/board threw in toText\(\)/);
    const toText = () => {
      throw new Error("no text");
    };
    onTestFinished(registerBoardView({ toText }));
    expect(displayContentFor("/b/board.canvas", "card")).toBeNull();
  });
});

describe("tocContentFor", () => {
  it("passes the display content through for markdown", () => {
    expect(tocContentFor("/notes/a.md", "# Hi")).toBe("# Hi");
  });

  it("keeps the outline empty for a plugin's view despite projected headings", () => {
    onTestFinished(registerBoardView());
    expect(tocContentFor("/b/board.canvas", "# Card heading")).toBeNull();
  });

  it("keeps the outline empty for a D2 file (suppressed display)", () => {
    // `#` comments in D2 source would otherwise read as outline headings.
    expect(tocContentFor("/d/arch.d2", displayContentFor("/d/arch.d2", "# c"))).toBeNull();
  });

  it("passes through when there is no path", () => {
    expect(tocContentFor(undefined, "x")).toBe("x");
  });
});
