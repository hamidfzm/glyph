import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_KEYMAP, loadEditorKeymap } from "./editorKeymap";

describe("loadEditorKeymap", () => {
  it("adds nothing for the default preset", async () => {
    expect(await loadEditorKeymap("default")).toBe(DEFAULT_KEYMAP);
  });

  it("installs Vim as a leading extension", async () => {
    const { leading, extraKeys } = await loadEditorKeymap("vim");
    expect(leading.length).toBeGreaterThan(0);
    expect(extraKeys).toHaveLength(0);
  });

  it("supplies VSCode bindings as extra keys", async () => {
    const { leading, extraKeys } = await loadEditorKeymap("vscode");
    expect(leading).toHaveLength(0);
    expect(extraKeys.length).toBeGreaterThan(0);
  });

  it("hands a remount the same extensions, so the editor is not rebuilt twice", async () => {
    expect(await loadEditorKeymap("vim")).toBe(await loadEditorKeymap("vim"));
  });
});

describe("loadEditorKeymap when the keymap chunk cannot load", () => {
  afterEach(() => {
    vi.doUnmock("@replit/codemirror-vim");
    vi.doUnmock("./telemetry");
    vi.resetModules();
  });

  it("opens with the default keymap, reports the error, and retries on the next load", async () => {
    vi.resetModules();
    const failure = new Error("chunk failed");
    vi.doMock("@replit/codemirror-vim", () => {
      throw failure;
    });
    const captureException = vi.fn();
    vi.doMock("./telemetry", () => ({ captureException }));
    const keymap = await import("./editorKeymap");

    expect(await keymap.loadEditorKeymap("vim")).toBe(keymap.DEFAULT_KEYMAP);
    expect(captureException).toHaveBeenCalledWith(expect.objectContaining({ cause: failure }));

    vi.doMock("@replit/codemirror-vim", () => ({ vim: () => ["vim"] }));
    expect((await keymap.loadEditorKeymap("vim")).leading).toEqual([["vim"]]);
  });
});
