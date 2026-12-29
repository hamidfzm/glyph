import { afterEach, describe, expect, it, vi } from "vitest";
import { createViewedDocument } from "./viewedDocument";

afterEach(() => vi.restoreAllMocks());

describe("createViewedDocument", () => {
  it("tells listeners of new text, and only of new text", () => {
    const { document, setText } = createViewedDocument("/p/a.x", { text: "one", mode: "view" });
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
    const { document, setText } = createViewedDocument("/p/a.x", { text: "one", mode: "view" });
    const other = vi.fn();
    document.onChange(() => {
      throw new Error("plugin bug");
    });
    document.onChange(other);

    setText("two");
    expect(other).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
  });

  it("tells listeners of another mode, and only of another", () => {
    const { document, setMode } = createViewedDocument("/p/a.x", { text: "", mode: "view" });
    const seen: string[] = [];
    document.onModeChange(() => seen.push(document.getMode()));

    setMode("view");
    setMode("edit");
    expect(seen).toEqual(["edit"]);
  });

  it("keeps its text when the app refuses a commit", () => {
    const { document } = createViewedDocument("/p/a.x", {
      text: "one",
      mode: "edit",
      onCommit: () => false,
    });
    expect(document.commit("two")).toBe(false);
    expect(document.getText()).toBe("one");
  });

  it("refuses a commit from a read-only view, and one that is not text", () => {
    const readOnly = createViewedDocument("/p/a.x", { text: "", mode: "view" });
    expect(() => readOnly.document.commit("two")).toThrow(/only an editable/);

    const onCommit = vi.fn(() => true);
    const editable = createViewedDocument("/p/a.x", { text: "", mode: "edit", onCommit });
    expect(() => editable.document.commit(null as unknown as string)).toThrow(/text/);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
