import { invoke } from "@tauri-apps/api/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applied,
  captureListener,
  changeOnDisk,
  defaultOptions,
  deliver,
  fileOf,
  holdWrites,
  type Invoker,
  makeInvoker,
  mockWriteFile,
  openWorkspaceNote,
  renamesTo,
  resetTabsMocks,
  writesOf,
} from "@/test/tabsHarness";
import { useTabs } from "./useTabs";

vi.mock("@/lib/pickers", () => ({
  pickFolder: vi.fn(),
  pickFiles: vi.fn(),
  pickSaveDocument: vi.fn(),
  pickNewWorkspace: vi.fn(),
}));

beforeEach(resetTabsMocks);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useTabs programmatic edits", () => {
  it("toggleTask in view mode writes to disk and records an undoable edit", async () => {
    const writeFile = vi.fn().mockResolvedValue(undefined);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => "- [ ] task",
        write_file: writeFile as unknown as Invoker,
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/tasks.md");
    });
    const tabId = result.current.tabs[0].id;

    await act(async () => {
      await result.current.toggleTask(tabId, 1);
    });
    expect(writeFile).toHaveBeenCalledWith("write_file", {
      path: "/p/tasks.md",
      content: "- [x] task",
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.content).toBe("- [x] task");
    }

    await act(async () => {
      await result.current.undoEdit(tabId);
    });
    expect(writeFile).toHaveBeenLastCalledWith("write_file", {
      path: "/p/tasks.md",
      content: "- [ ] task",
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.content).toBe("- [ ] task");
    }

    await act(async () => {
      await result.current.redoEdit(tabId);
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.content).toBe("- [x] task");
    }
  });

  it("toggleTask in edit mode mutates editContent and is undoable", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => "- [ ] task",
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ defaultEditorMode: "edit" })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/tasks.md");
    });
    const tabId = result.current.tabs[0].id;

    await act(async () => {
      await result.current.toggleTask(tabId, 1);
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.editContent).toBe("- [x] task");
      expect(result.current.tabs[0].file.dirty).toBe(true);
    }

    await act(async () => {
      await result.current.undoEdit(tabId);
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.editContent).toBe("- [ ] task");
    }
  });

  it("toggleTask in view mode keeps a clean leftover edit buffer in step", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => "- [ ] a",
        write_file: async () => undefined,
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/tasks.md");
    });
    const tabId = result.current.tabs[0].id;

    // Entering edit mode seeds editContent; leaving without typing leaves it
    // behind as a clean copy of the content.
    act(() => {
      result.current.setTabMode(tabId, "edit");
    });
    act(() => {
      result.current.setTabMode(tabId, "view");
    });

    await act(async () => {
      await result.current.toggleTask(tabId, 1);
    });
    if (result.current.tabs[0].kind === "file") {
      // Both content and the leftover buffer must advance, or the pane (which
      // renders the buffer when there is one) would show the unticked box.
      expect(result.current.tabs[0].file.content).toBe("- [x] a");
      expect(result.current.tabs[0].file.editContent).toBe("- [x] a");
      expect(result.current.tabs[0].file.dirty).toBe(false);
    }
  });

  it("commitEdit in view mode stays unsaved until the tab is saved, and is undoable", async () => {
    const writeFile = vi.fn().mockResolvedValue(undefined);
    mockWriteFile(writeFile, { read_file: async () => "A" });
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFile("/p/board.canvas");
    });
    const tabId = result.current.tabs[0].id;

    act(() => expect(result.current.commitEdit(tabId, "B")).toBe(true));
    expect(fileOf(result)).toMatchObject({ mode: "view", editContent: "B", dirty: true });
    expect(writeFile).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.saveDocument(tabId);
    });
    expect(writesOf(writeFile)).toEqual([{ path: "/p/board.canvas", content: "B" }]);
    await act(async () => {
      await result.current.undoEdit(tabId);
    });
    expect(fileOf(result)).toMatchObject({ content: "A", editContent: "A", dirty: false });
  });

  it("commitEdit in edit mode mutates editContent and ignores no-op writes", async () => {
    const writeFile = vi.fn().mockResolvedValue(undefined);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => "A",
        write_file: writeFile as unknown as Invoker,
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ defaultEditorMode: "edit" })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/doc.md");
    });
    const tabId = result.current.tabs[0].id;

    // No-op: committing the unchanged content does nothing.
    await act(async () => {
      await result.current.commitEdit(tabId, "A");
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.dirty).toBe(false);
    }

    await act(async () => {
      await result.current.commitEdit(tabId, "B");
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.editContent).toBe("B");
      expect(result.current.tabs[0].file.dirty).toBe(true);
    }
  });

  it("renames a note only once its toggle in flight is written", async () => {
    const { writeFile, started, release } = holdWrites(1, {
      read_file: async () => "- [ ] task",
      rename_path: renamesTo("/p/ws/b.md"),
    });
    const { result } = renderHook(() => useTabs(defaultOptions()));
    const tabId = await openWorkspaceNote(result);

    let toggling: Promise<void> | undefined;
    await act(async () => {
      toggling = result.current.toggleTask(tabId, 1);
      await started[0].promise;
    });
    let renaming: Promise<string | null> | undefined;
    await deliver(() => {
      renaming = result.current.renamePath("/p/ws/a.md", "b");
    });
    expect(applied("rename_path")).toBe(false);
    await act(async () => {
      release[0].resolve();
      await Promise.all([toggling, renaming]);
    });

    // The toggle reached a.md before it moved, so b.md holds it.
    expect(writesOf(writeFile)).toEqual([{ path: "/p/ws/a.md", content: "- [x] task" }]);
    expect(fileOf(result).path).toBe("/p/ws/b.md");
    expect(fileOf(result).content).toBe("- [x] task");
    expect(fileOf(result).dirty).toBe(false);

    await act(async () => {
      await result.current.undoEdit(tabId);
    });
    expect(writesOf(writeFile).at(-1)).toEqual({ path: "/p/ws/b.md", content: "- [ ] task" });
  });

  it("an edit asked while a rename waits on a write is written at the new path only", async () => {
    const { writeFile, started, release } = holdWrites(1, {
      read_file: async () => "- [ ] a\n- [ ] b",
      rename_path: renamesTo("/p/ws/b.md"),
    });
    const { result } = renderHook(() => useTabs(defaultOptions()));
    const tabId = await openWorkspaceNote(result);

    let first: Promise<void> | undefined;
    await act(async () => {
      first = result.current.toggleTask(tabId, 1);
      await started[0].promise;
    });
    let renaming: Promise<string | null> | undefined;
    await deliver(() => {
      renaming = result.current.renamePath("/p/ws/a.md", "b");
    });
    let second: Promise<void> | undefined;
    act(() => {
      second = result.current.toggleTask(tabId, 2);
    });
    await act(async () => {
      release[0].resolve();
      await Promise.all([first, renaming, second]);
    });

    // The second runs after the rename, and writing a.md would bring the old file back beside b.md.
    expect(writesOf(writeFile)).toEqual([
      { path: "/p/ws/a.md", content: expect.stringContaining("- [x] a") },
      { path: "/p/ws/b.md", content: expect.stringContaining("- [x] b") },
    ]);
    expect(fileOf(result).path).toBe("/p/ws/b.md");
    expect(fileOf(result).content).toContain("- [x] b");
    expect(fileOf(result).dirty).toBe(false);
  });

  it.each(["undoEdit", "redoEdit"] as const)(
    "a commit made while %s is written keeps its undo step",
    async (step) => {
      mockWriteFile(vi.fn().mockResolvedValue(undefined), { read_file: async () => "one" });
      const { result } = renderHook(() => useTabs(defaultOptions()));
      const tabId = await openWorkspaceNote(result);
      act(() => void result.current.commitEdit(tabId, "two"));
      await act(async () => void (await result.current.saveDocument(tabId)));
      if (step === "redoEdit") await act(() => result.current.undoEdit(tabId));

      const { started, release } = holdWrites(1);
      const before = fileOf(result).editContent;
      let stepping: Promise<void> | undefined;
      await act(async () => {
        stepping = result.current[step](tabId);
        await started[0].promise;
      });
      act(() => void result.current.commitEdit(tabId, "three"));
      await act(async () => {
        release[0].resolve();
        await stepping;
      });
      expect(fileOf(result)).toMatchObject({ editContent: "three", dirty: true });

      await act(() => result.current.undoEdit(tabId));
      expect(fileOf(result).editContent).toBe(before);
    },
  );

  it("commitEdit is a no-op for an unknown tab id", async () => {
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.commitEdit("nope", "X");
    });
  });

  it("commitEdit is a no-op for a plugin tab", async () => {
    // Graph tabs have no document, so the activeFileOf read inside commitEdit
    // comes back null and nothing is written.
    const writeFile = vi.fn().mockResolvedValue(undefined);
    mockWriteFile(writeFile);
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFolder("/p/ws");
    });
    act(() => {
      result.current.openPluginTab("notes/board");
    });
    const pluginTabId = result.current.tabs.find((t) => t.kind === "plugin")?.id as string;

    await act(async () => {
      await result.current.commitEdit(pluginTabId, "X");
    });
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("commitEdit diffs against the live edit buffer when one exists", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ read_file: async () => "A" }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ defaultEditorMode: "edit" })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/doc.md");
    });
    const tabId = result.current.tabs[0].id;

    act(() => {
      result.current.updateEditContent(tabId, "DRAFT");
    });
    // No-op: the committed content matches the edit buffer, not the disk content.
    await act(async () => {
      await result.current.commitEdit(tabId, "DRAFT");
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.editContent).toBe("DRAFT");
    }

    await act(async () => {
      await result.current.commitEdit(tabId, "NEW");
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.editContent).toBe("NEW");
    }

    // Undo restores the edit buffer the commit was diffed against.
    await act(async () => {
      await result.current.undoEdit(tabId);
    });
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.editContent).toBe("DRAFT");
    }
  });

  it("toggleTask records no undo entry when the disk write fails", async () => {
    const writeFile = vi.fn().mockRejectedValue(new Error("disk full"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => "- [ ] a",
        write_file: writeFile as unknown as Invoker,
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/tasks.md");
    });
    const tabId = result.current.tabs[0].id;

    await act(async () => {
      await result.current.toggleTask(tabId, 1);
    });
    expect(writeFile).toHaveBeenCalledOnce();
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.content).toBe("- [ ] a");
    }

    // Nothing was pushed onto the history stack, so undo has nothing to write.
    await act(async () => {
      await result.current.undoEdit(tabId);
    });
    expect(writeFile).toHaveBeenCalledOnce();
    errorSpy.mockRestore();
  });

  it("undoEdit is a no-op when there is no history", async () => {
    const writeFile = vi.fn().mockResolvedValue(undefined);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => "- [ ] task",
        write_file: writeFile as unknown as Invoker,
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/tasks.md");
    });
    const tabId = result.current.tabs[0].id;

    await act(async () => {
      await result.current.undoEdit(tabId);
    });
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("an external file-changed reload drops the undo stack", async () => {
    const writeFile = vi.fn().mockResolvedValue(undefined);
    let body = "- [ ] task";
    const fileChanged = captureListener("file-changed");
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => body,
        write_file: writeFile as unknown as Invoker,
      }) as typeof invoke,
    );

    const { result } = renderHook(() => useTabs(defaultOptions({ autoReload: true })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/tasks.md");
    });
    const tabId = result.current.tabs[0].id;

    await act(async () => {
      await result.current.toggleTask(tabId, 1);
    });
    writeFile.mockClear();

    body = "EXTERNAL EDIT";
    await changeOnDisk(fileChanged, "/p/tasks.md");

    await act(async () => {
      await result.current.undoEdit(tabId);
    });
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("the watcher's echo of a toggle keeps the undo stack", async () => {
    const writeFile = vi.fn().mockResolvedValue(undefined);
    let body = "- [ ] task";
    const fileChanged = captureListener("file-changed");
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => body,
        write_file: writeFile as unknown as Invoker,
      }) as typeof invoke,
    );

    const { result } = renderHook(() => useTabs(defaultOptions({ autoReload: true })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/tasks.md");
    });
    const tabId = result.current.tabs[0].id;

    await act(async () => {
      await result.current.toggleTask(tabId, 1);
    });

    // The disk holds what the toggle wrote, and the watcher reports that write.
    body = "- [x] task";
    await changeOnDisk(fileChanged, "/p/tasks.md");

    await act(async () => {
      await result.current.undoEdit(tabId);
    });
    expect(writeFile).toHaveBeenLastCalledWith("write_file", {
      path: "/p/tasks.md",
      content: "- [ ] task",
    });
  });

  it("skips an external reload while the file is dirty in edit mode", async () => {
    // Covers the guard that protects unsaved edits: a file-changed event must
    // not overwrite the in-memory editContent when the tab is dirty.
    let body = "original";
    const fileChanged = captureListener("file-changed");
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ read_file: async () => body }) as typeof invoke,
    );

    const { result } = renderHook(() => useTabs(defaultOptions({ autoReload: true })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/a.md");
    });
    const tabId = result.current.tabs[0].id;

    act(() => {
      result.current.setTabMode(tabId, "edit");
    });
    act(() => {
      result.current.updateEditContent(tabId, "unsaved work");
    });

    body = "EXTERNAL CHANGE";
    await act(async () => {
      fileChanged.handler?.({ payload: "/p/a.md" });
      await new Promise((r) => setTimeout(r, 350));
    });

    // The dirty edit buffer is preserved; the external change is not pulled in
    // (content stays the originally-loaded body, not the EXTERNAL CHANGE).
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.editContent).toBe("unsaved work");
      expect(result.current.tabs[0].file.content).toBe("original");
    }
  });

  it("ignores a file-changed event for an image path without reading it", async () => {
    // Images are never read as text; the auto-reload guard short-circuits on an
    // image path before any read_file, even if a stray event arrives.
    const fileChanged = captureListener("file-changed");
    const { result } = renderHook(() => useTabs(defaultOptions({ autoReload: true })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/diagram.svg");
    });
    vi.mocked(invoke).mockClear();

    await act(async () => {
      fileChanged.handler?.({ payload: "/p/diagram.svg" });
      await new Promise((r) => setTimeout(r, 350));
    });

    expect(invoke).not.toHaveBeenCalledWith("read_file", { path: "/p/diagram.svg" });
  });
});
