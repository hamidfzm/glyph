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

  it("hands every caller the same extensions, so each editor builds its view once", async () => {
    expect(await loadEditorKeymap("vim")).toBe(await loadEditorKeymap("vim"));
  });
});

describe("loadEditorKeymap when the keymap chunk cannot load", () => {
  afterEach(() => {
    vi.doUnmock("./vimKeymap");
    vi.resetModules();
  });

  it("rejects, and loads the keymap on the next call once the chunk is back", async () => {
    vi.resetModules();
    const failure = new Error("chunk failed");
    vi.doMock("./vimKeymap", () => {
      throw failure;
    });
    const keymap = await import("./editorKeymap");

    await expect(keymap.loadEditorKeymap("vim")).rejects.toMatchObject({ cause: failure });

    vi.doMock("./vimKeymap", () => ({ vim: () => ["vim"] }));
    expect((await keymap.loadEditorKeymap("vim")).leading).toEqual([["vim"]]);
  });
});
