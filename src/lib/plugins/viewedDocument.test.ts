import { afterEach, describe, expect, it, vi } from "vitest";
import { createViewedDocument } from "./viewedDocument";

afterEach(() => vi.restoreAllMocks());

describe("createViewedDocument", () => {
  it("tells listeners of new text, and only of new text", () => {
    const { document, setText } = createViewedDocument("/p/a.x", "one");
    const seen: string[] = [];
    const stop = document.onChange(() => seen.push(document.getText()));

    setText("one");
    setText("two");
    stop();
    setText("three");
    expect(seen).toEqual(["two"]);
    expect(document.getText()).toBe("three");
  });

  it("keeps telling the others when one listener throws", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { document, setText } = createViewedDocument("/p/a.x", "one");
    const other = vi.fn();
    document.onChange(() => {
      throw new Error("plugin bug");
    });
    document.onChange(other);

    setText("two");
    expect(other).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
  });
});
