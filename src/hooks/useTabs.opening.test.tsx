import { invoke } from "@tauri-apps/api/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCliExportRequest, resetCliExportRequestCache } from "@/lib/cliExport";
import { deferred } from "@/test/deferred";
import { defaultOptions, makeInvoker, resetTabsMocks, spelledAs } from "@/test/tabsHarness";
import { useTabs } from "./useTabs";

vi.mock("@/lib/pickers", () => ({
  pickFolder: vi.fn(),
  pickFiles: vi.fn(),
  pickSaveDocument: vi.fn(),
  pickNewWorkspace: vi.fn(),
}));

beforeEach(() => {
  resetTabsMocks();
  resetCliExportRequestCache();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useTabs opening documents", () => {
  it("opens a new file tab on openFile", async () => {
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/new.md");
    });

    expect(result.current.tabs).toHaveLength(1);
    expect(result.current.activeTab?.id).toBe(result.current.tabs[0].id);
  });

  it("raises the window that already holds the note instead of opening a copy", async () => {
    // One note, one window: a second buffer over the same path would give it a
    // second autosave chain, and the later write would drop the other's edits.
    const elsewhere = vi.fn(async () => true);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ window_showing_file: elsewhere }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/elsewhere.md");
    });

    // An explicit open raises the holder, which is what the user asked for.
    expect(elsewhere).toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith("window_showing_file", {
      path: "/p/elsewhere.md",
      focus: true,
    });
    expect(result.current.tabs).toHaveLength(0);
  });

  it("opens here when the elsewhere check fails", async () => {
    // Fails open: a backend hiccup degrades to the old behavior rather than
    // refusing to open anything.
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        window_showing_file: async () => {
          throw new Error("no registry");
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/new.md");
    });

    expect(result.current.tabs).toHaveLength(1);
  });

  // A recent file that has since been moved or deleted, clicked on the welcome screen.
  it("says when a file that was asked for does not open, and not for an implicit open", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => {
          throw new Error("not found");
        },
      }) as typeof invoke,
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onWorkspaceNotice = vi.fn();
    const { result } = renderHook(() => useTabs({ ...defaultOptions(), onWorkspaceNotice }));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/gone.md", { implicit: true });
    });
    expect(onWorkspaceNotice).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.openFile("/p/gone.md");
    });
    expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith({
      key: "error.couldntOpenFile",
      values: { name: "gone.md" },
    });
    expect(result.current.tabs).toHaveLength(0);
  });

  it("says so for a kind of file that nothing here can open any more", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const onWorkspaceNotice = vi.fn();
    const { result } = renderHook(() => useTabs({ ...defaultOptions(), onWorkspaceNotice }));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/board.excalidraw", { implicit: true });
    });
    expect(onWorkspaceNotice).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.openFile("/p/board.excalidraw");
    });
    expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith({
      key: "error.couldntOpenFile",
      values: { name: "board.excalidraw" },
    });
  });

  it("does not raise another window for an implicit open", async () => {
    // A workspace auto-loading its remembered file, or history replaying an
    // entry, must not yank the user to a window they did not ask for.
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ window_showing_file: async () => true }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    let opened: string | undefined;
    await act(async () => {
      opened = await result.current.openFile("/p/elsewhere.md", { implicit: true });
    });

    expect(opened).toBeUndefined();
    expect(invoke).toHaveBeenCalledWith("window_showing_file", {
      path: "/p/elsewhere.md",
      focus: false,
    });
    expect(result.current.tabs).toHaveLength(0);
  });

  it("reports that the file opened here", async () => {
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    let opened: string | undefined;
    await act(async () => {
      opened = await result.current.openFile("/p/new.md");
    });
    expect(opened).toBeDefined();

    // Re-opening activates the existing tab, which still counts as shown here.
    await act(async () => {
      opened = await result.current.openFile("/p/new.md");
    });
    expect(opened).toBeDefined();
    expect(result.current.tabs).toHaveLength(1);
  });

  it("refuses to open a file whose extension isn't a supported type", async () => {
    // openFile gates unsupported extensions so a random `.txt` / `.html`
    // can't reach the renderer with embedded HTML / JS.
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/evil.txt");
    });

    expect(result.current.tabs).toHaveLength(0);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("unsupported"));
    warnSpy.mockRestore();
  });

  it("opens a Jupyter notebook in view mode", async () => {
    // `.ipynb` is a supported type and is forced into view mode (read-only)
    // regardless of the default editor mode.
    const { result } = renderHook(() =>
      useTabs({ ...defaultOptions(), defaultEditorMode: "edit" }),
    );
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/analysis.ipynb");
    });

    expect(result.current.tabs).toHaveLength(1);
    const tab = result.current.tabs[0];
    expect(tab.kind === "file" ? tab.file.mode : null).toBe("view");
  });

  it("opens a .d2 file in view mode keeping its raw body", async () => {
    // A `.d2` body is diagram source: it opens read-only, and the viewer fences
    // it at render time for whichever plugin renders D2.
    const { result } = renderHook(() =>
      useTabs({ ...defaultOptions(), defaultEditorMode: "edit" }),
    );
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/diagram.d2");
    });

    const tab = result.current.tabs[0];
    expect(tab.kind === "file" ? tab.file.mode : null).toBe("view");
    const content = tab.kind === "file" ? tab.file.content : null;
    expect(content).not.toContain("```");
    expect(content).toContain("FILE BODY");
  });

  it("opens an image in view mode without reading it as text", async () => {
    // Images are binary: openFile must skip read_file (and the file watch)
    // entirely and only check the file is there, opening the read-only image viewer.
    const { result } = renderHook(() =>
      useTabs({ ...defaultOptions(), defaultEditorMode: "edit" }),
    );
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/diagram.svg");
    });

    expect(result.current.tabs).toHaveLength(1);
    const tab = result.current.tabs[0];
    expect(tab.kind === "file" ? tab.file.mode : null).toBe("view");
    expect(tab.kind === "file" ? tab.file.content : "x").toBeNull();
    expect(invoke).not.toHaveBeenCalledWith("read_file", { path: "/p/diagram.svg" });
    expect(invoke).not.toHaveBeenCalledWith("watch_file", { path: "/p/diagram.svg" });
    expect(invoke).toHaveBeenCalledWith("check_path_exists", { path: "/p/diagram.svg" });
  });

  it("opens no tab for an image the backend refuses", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        check_path_exists: async () => {
          throw new Error("Failed to find path");
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/gone.png");
    });

    expect(result.current.tabs).toHaveLength(0);
    expect(errorSpy).toHaveBeenCalledWith("Failed to open file:", expect.anything());
  });

  it("opens the document of a headless export in view mode", async () => {
    // `glyph export notes.md --format pdf` snapshots the rendered viewer, and
    // edit mode mounts only the editor: the export would wait out its render
    // deadline and fail with nothing to export.
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        get_cli_export: async () => ({
          input: "/p/notes.md",
          format: "pdf",
          output: "/p/notes.pdf",
        }),
        take_pending_opens: async () => [{ kind: "file", path: "/p/notes.md" }],
      }) as typeof invoke,
    );
    await getCliExportRequest();

    const { result } = renderHook(() =>
      useTabs({ ...defaultOptions(), defaultEditorMode: "edit" }),
    );
    await waitFor(() => expect(result.current.initializing).toBe(false));

    expect(result.current.tabs).toHaveLength(1);
    const tab = result.current.tabs[0];
    expect(tab.kind === "file" ? tab.file.mode : null).toBe("view");
  });

  it("never marks a notebook tab dirty when toggled into edit mode", async () => {
    // Notebooks are read-only: switching modes shows the JSON source view, not
    // an editor. The tab must never become dirty, or autosave would write the
    // raw JSON back and could corrupt the notebook.
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/analysis.ipynb");
    });
    const id = result.current.tabs[0].id;

    await act(async () => {
      result.current.setTabMode(id, "edit");
    });

    const tab = result.current.tabs[0];
    const file = tab.kind === "file" ? tab.file : null;
    expect(file?.mode).toBe("edit");
    expect(file?.dirty).toBe(false);
  });

  it("activates the existing tab instead of duplicating", async () => {
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/x.md");
    });
    await act(async () => {
      await result.current.openFile("/p/y.md");
    });
    await act(async () => {
      await result.current.openFile("/p/x.md");
    });

    expect(result.current.tabs).toHaveLength(2);
    if (result.current.activeTab?.kind === "file") {
      expect(result.current.activeTab.file.path).toBe("/p/x.md");
    }
  });

  it("records a workspace note via workspace_set_last_file on open", async () => {
    const setLastFile = vi.fn(async () => undefined);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ workspace_set_last_file: setLastFile }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFolder("/p/ws");
    });
    setLastFile.mockClear();

    await act(async () => {
      await result.current.openFile("/p/ws/note.md");
    });

    expect(setLastFile).toHaveBeenCalledWith("workspace_set_last_file", {
      workspaceRoot: "/p/ws",
      filePath: "/p/ws/note.md",
    });
  });

  it("does not record a loose file outside the workspace as the last file", async () => {
    const setLastFile = vi.fn(async () => undefined);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ workspace_set_last_file: setLastFile }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFolder("/p/ws");
    });
    setLastFile.mockClear();

    await act(async () => {
      await result.current.openFile("/q/loose.md");
    });

    expect(setLastFile).not.toHaveBeenCalled();
  });

  it("still opens the tab when workspace_set_last_file fails", async () => {
    // The remember-last-file write is fire-and-forget; a failure is never
    // fatal to opening the document.
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        workspace_set_last_file: async () => {
          throw new Error("state.json unwritable");
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFolder("/p/ws");
    });
    await act(async () => {
      await result.current.openFile("/p/ws/note.md");
    });

    expect(
      result.current.tabs.some((t) => t.kind === "file" && t.file.path === "/p/ws/note.md"),
    ).toBe(true);
  });

  it("treats a file path equal to the workspace root as inside the workspace", async () => {
    // Defensive equality arm of the membership check. A root that is itself a
    // file path can't happen through the UI, but the guard exists and the
    // mocks don't care what the root looks like.
    const setLastFile = vi.fn(async () => undefined);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ workspace_set_last_file: setLastFile }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFolder("/p/odd.md");
    });
    setLastFile.mockClear();

    await act(async () => {
      await result.current.openFile("/p/odd.md");
    });

    expect(setLastFile).toHaveBeenCalledWith("workspace_set_last_file", {
      workspaceRoot: "/p/odd.md",
      filePath: "/p/odd.md",
    });
  });
});

describe("useTabs opening one file under two spellings", () => {
  const ONE_FILE = "C:\\p\\a.md";
  const OTHER_SPELLINGS = {
    "\\\\?\\C:\\p\\a.md": ONE_FILE,
    "C:\\p\\A.md": ONE_FILE,
  };

  it("activates the open tab whichever spelling arrives", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ document_path: spelledAs(OTHER_SPELLINGS) }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    const opened: (string | undefined)[] = [];
    for (const path of ["\\\\?\\C:\\p\\a.md", ONE_FILE, "C:\\p\\A.md"]) {
      await act(async () => {
        opened.push(await result.current.openFile(path));
      });
    }

    expect(result.current.tabs).toHaveLength(1);
    expect(result.current.activeFile?.path).toBe(ONE_FILE);
    expect(new Set(opened).size).toBe(1);
    const watched = vi.mocked(invoke).mock.calls.filter((call) => call[0] === "watch_file");
    expect(watched).toEqual([["watch_file", { path: ONE_FILE }]]);
  });

  it("activates a tab named by its own path in the same tick, with no lookup", async () => {
    // A search hit jumps within the document straight after this call.
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFile("/p/a.md");
    });
    await act(async () => {
      await result.current.openFile("/p/b.md");
    });
    vi.mocked(invoke).mockClear();

    act(() => {
      void result.current.openFile("/p/a.md");
    });

    expect(result.current.activeFile?.path).toBe("/p/a.md");
    expect(invoke).not.toHaveBeenCalledWith("document_path", expect.anything());
  });

  it("reports the one tab when two opens of a file overlap", async () => {
    const read = deferred<string>();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ read_file: () => read.promise }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    let opened: (string | undefined)[] = [];
    await act(async () => {
      const opens = Promise.all([
        result.current.openFile("/p/a.md"),
        result.current.openFile("/p/a.md"),
      ]);
      read.resolve("body");
      opened = await opens;
    });

    expect(result.current.tabs).toHaveLength(1);
    expect(opened).toEqual([result.current.tabs[0].id, result.current.tabs[0].id]);
  });

  it("asks the other windows about the file under its one spelling", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ document_path: spelledAs(OTHER_SPELLINGS) }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("C:\\p\\A.md");
    });

    expect(invoke).toHaveBeenCalledWith("window_showing_file", { path: ONE_FILE, focus: true });
  });

  it("records the file in Recent Files under its one spelling", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ document_path: spelledAs(OTHER_SPELLINGS) }) as typeof invoke,
    );
    const onSettingsChange = vi.fn();
    const { result } = renderHook(() => useTabs(defaultOptions({ onSettingsChange })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("\\\\?\\C:\\p\\a.md");
    });

    expect(onSettingsChange).toHaveBeenCalledWith("behavior.recentFiles", [ONE_FILE]);
  });

  it("keeps two tabs for two names the volume holds apart", async () => {
    // A case-sensitive volume: the backend spells each as given.
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/Notes.md");
    });
    await act(async () => {
      await result.current.openFile("/p/notes.md");
    });

    expect(result.current.tabs).toHaveLength(2);
  });

  it("opens a path the backend will not spell as it was given", async () => {
    // The read that follows is the one that reports a refusal.
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        document_path: async () => {
          throw new Error("path is outside the allowed workspaces and files");
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("/p/a.md");
    });

    expect(invoke).toHaveBeenCalledWith("read_file", { path: "/p/a.md" });
    expect(result.current.activeFile?.path).toBe("/p/a.md");
  });

  it("marks a note created in the workspace for editing under its one spelling", async () => {
    const created = "C:\\p\\ws\\Untitled.md";
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        create_note: async () => "\\\\?\\C:\\p\\ws\\Untitled.md",
        document_path: spelledAs({ "\\\\?\\C:\\p\\ws\\Untitled.md": created }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("C:\\p\\ws");
    });

    await act(async () => {
      await result.current.createNoteInWorkspace();
    });

    expect(result.current.activeFile?.path).toBe(created);
    expect(result.current.activeFile?.mode).toBe("edit");
  });
});

describe("mobile file opening", () => {
  // These tests flip the platform mock to mobile; restore it so later describes
  // don't silently take the mobile read path.
  afterEach(async () => {
    const { platform } = await import("@tauri-apps/plugin-os");
    vi.mocked(platform).mockReturnValue("macos");
  });

  it("reads picked files via the fs plugin and skips the watch", async () => {
    const { platform } = await import("@tauri-apps/plugin-os");
    vi.mocked(platform).mockReturnValue("android");
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    vi.mocked(readTextFile).mockResolvedValue("# from the picker");

    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("content://com.provider/doc.md");
    });

    expect(result.current.tabs).toHaveLength(1);
    expect(result.current.activeFile?.content).toBe("# from the picker");
    expect(vi.mocked(readTextFile)).toHaveBeenCalledWith("content://com.provider/doc.md");
    const commands = vi.mocked(invoke).mock.calls.map((c) => c[0]);
    expect(commands).not.toContain("document_path");
    expect(commands).not.toContain("read_file");
    expect(commands).not.toContain("watch_file");
  });

  it("opens an extensionless Android content URI instead of refusing it", async () => {
    // Android's document picker returns opaque `content://` URIs with no file
    // extension, so the extension-based support gate can't classify them; the
    // picker's type filter already restricted the choice, so they must open.
    const { platform } = await import("@tauri-apps/plugin-os");
    vi.mocked(platform).mockReturnValue("android");
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    vi.mocked(readTextFile).mockResolvedValue("# picked");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile(
        "content://com.android.providers.media.documents/document/document%3A1000000036",
      );
    });

    expect(result.current.tabs).toHaveLength(1);
    expect(result.current.activeFile?.content).toBe("# picked");
    expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining("unsupported"));
    warnSpy.mockRestore();
  });

  it("opens picked images without the Rust-side check", async () => {
    const { platform } = await import("@tauri-apps/plugin-os");
    vi.mocked(platform).mockReturnValue("android");

    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFile("content://com.provider/photo.png");
    });

    expect(result.current.tabs).toHaveLength(1);
    const commands = vi.mocked(invoke).mock.calls.map((c) => c[0]);
    expect(commands).not.toContain("check_path_exists");
  });
});
