import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { platform } from "@tauri-apps/plugin-os";
import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabsContext, type TabsContextValue } from "@/contexts/TabsContext";
import { isPathInside, movedPath } from "@/lib/paths";
import { EDITOR_MODE } from "@/lib/settings";
import { expectConsole } from "@/test/consoleGuard";
import { deferred } from "@/test/deferred";
import { boardView } from "@/test/fixtures/boardView";
import { renderTabStrip } from "@/test/renderTabStrip";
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
  relinked,
  renamesTo,
  resetTabsMocks,
  type TabsHook,
  trashed,
  vaultSnapshot,
  writesOf,
} from "@/test/tabsHarness";
import { useCreateWikilinkNote } from "./useCreateWikilinkNote";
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

async function openWorkspace(result: TabsHook) {
  await waitFor(() => expect(result.current.initializing).toBe(false));
  await act(async () => {
    await result.current.openFolder("/p/ws");
  });
}

/** Open `path` in edit mode with a typed, unsaved change. */
async function openDirty(result: TabsHook, path: string, edit: string) {
  await act(async () => {
    await result.current.openFile(path);
  });
  const tabId = result.current.tabs[0].id;
  act(() => {
    result.current.setTabMode(tabId, EDITOR_MODE.edit);
    result.current.updateEditContent(tabId, edit);
  });
}

describe("useTabs renaming, moving and deleting", () => {
  it("deletePath confirms, invokes delete_path, and refreshes", async () => {
    vi.mocked(ask).mockResolvedValue(true);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        delete_path: trashed,
        read_directory: async () => [],
      }) as typeof invoke,
    );
    const onWorkspaceNotice = vi.fn();
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await openWorkspace(result);

    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.deletePath("/p/ws/note.md");
    });

    expect(ok).toBe(true);
    expect(invoke).toHaveBeenCalledWith("delete_path", {
      path: "/p/ws/note.md",
      root: "/p/ws",
    });
    expect(onWorkspaceNotice).not.toHaveBeenCalled();
  });

  it("deletePath does nothing when the confirmation is declined", async () => {
    vi.mocked(ask).mockResolvedValue(false);
    const onWorkspaceNotice = vi.fn();
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await openWorkspace(result);

    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.deletePath("/p/ws/note.md");
    });

    expect(ok).toBe(false);
    expect(invoke).not.toHaveBeenCalledWith("delete_path", expect.anything());
    expect(onWorkspaceNotice).not.toHaveBeenCalled();
  });

  it("deletePath words the confirmation for the Trash, or the Recycle Bin on Windows", async () => {
    vi.mocked(ask).mockClear();
    vi.mocked(ask).mockResolvedValue(false);
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);

    await act(async () => {
      await result.current.deletePath("/p/ws/note.md");
    });
    vi.mocked(platform).mockImplementation(() => "windows");
    try {
      await act(async () => {
        await result.current.deletePath("/p/ws/note.md");
      });
    } finally {
      vi.mocked(platform).mockImplementation(() => "macos");
    }

    expect(vi.mocked(ask).mock.calls.map(([message]) => message)).toEqual([
      'Move "note.md" to the Trash?',
      'Move "note.md" to the Recycle Bin?',
    ]);
  });

  describe("when the Trash refuses the entry", () => {
    const refusing: Invoker = async (_cmd, args) =>
      args?.permanent
        ? { outcome: "gone" }
        : { outcome: "trashRefused", reason: "no Trash on this drive" };

    async function deleteRefused(answers: boolean[]) {
      vi.mocked(ask).mockClear();
      for (const answer of answers) vi.mocked(ask).mockResolvedValueOnce(answer);
      vi.mocked(invoke).mockImplementation(
        makeInvoker({ delete_path: refusing, read_directory: async () => [] }) as typeof invoke,
      );
      const onWorkspaceNotice = vi.fn();
      const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
      await openWorkspace(result);
      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.deletePath("/p/ws/note.md");
      });
      expect(onWorkspaceNotice).not.toHaveBeenCalled();
      return ok;
    }

    it("erases it once the user agrees to a permanent delete", async () => {
      expectConsole(/Failed to move to the Trash/);

      expect(await deleteRefused([true, true])).toBe(true);

      expect(vi.mocked(ask).mock.calls[1][0]).toBe(
        "\"note.md\" couldn't be moved to the Trash. Delete it permanently instead? This can't be undone.",
      );
      expect(invoke).toHaveBeenCalledWith("delete_path", {
        path: "/p/ws/note.md",
        root: "/p/ws",
        permanent: true,
      });
    });

    it("keeps it when the user declines the permanent delete", async () => {
      expectConsole(/Failed to move to the Trash/);

      expect(await deleteRefused([true, false])).toBe(false);

      expect(invoke).not.toHaveBeenCalledWith(
        "delete_path",
        expect.objectContaining({ permanent: true }),
      );
    });
  });

  describe("when the delete fails", () => {
    async function deleteFailing(delete_path: Invoker) {
      expectConsole(/Failed to delete/);
      vi.mocked(ask).mockResolvedValue(true);
      vi.mocked(invoke).mockImplementation(
        makeInvoker({ delete_path, read_directory: async () => [] }) as typeof invoke,
      );
      const onWorkspaceNotice = vi.fn();
      const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
      await openWorkspace(result);
      let ok: boolean | undefined;
      await act(async () => {
        ok = await result.current.deletePath("/p/ws/link.md");
      });
      return { ok, onWorkspaceNotice };
    }

    it("tells the user the entry was not deleted", async () => {
      const { ok, onWorkspaceNotice } = await deleteFailing(async () => {
        throw "Refusing to write outside the workspace";
      });

      expect(ok).toBe(false);
      expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith({
        key: "error.couldntDelete",
        values: { name: "link.md" },
      });
    });

    it("tells the user when the permanent delete they agreed to fails too", async () => {
      expectConsole(/Failed to move to the Trash/);

      const { ok, onWorkspaceNotice } = await deleteFailing(async (_cmd, args) => {
        if (args?.permanent) throw "Failed to delete: Permission denied";
        return { outcome: "trashRefused", reason: "no Trash on this drive" };
      });

      expect(ok).toBe(false);
      expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith({
        key: "error.couldntDelete",
        values: { name: "link.md" },
      });
    });
  });

  it("deletePath closes every open tab under the deleted path", async () => {
    vi.mocked(ask).mockResolvedValue(true);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        delete_path: trashed,
        read_directory: async () => [],
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/other.md");
    });
    await act(async () => {
      await result.current.openFile("/p/ws/sub/a.md");
    });
    // The doomed tab is active, so closing it must fall back to a neighbor.
    expect(result.current.activeTab?.kind).toBe("file");

    await act(async () => {
      await result.current.deletePath("/p/ws/sub");
    });

    expect(result.current.tabs).toHaveLength(1);
    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.path).toBe("/p/ws/other.md");
    }
    expect(result.current.activeTabId).toBe(result.current.tabs[0].id);
    expect(invoke).toHaveBeenCalledWith("unwatch_file", { path: "/p/ws/sub/a.md" });
  });

  it("deletePath is a no-op when no workspace is open", async () => {
    vi.mocked(ask).mockResolvedValue(true);
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.deletePath("/p/ws/x.md");
    });
    expect(ok).toBe(false);
  });

  it("duplicatePath invokes duplicate_path and refreshes", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        duplicate_path: async () => "/p/ws/note copy.md",
        read_directory: async () => [],
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);

    let newPath: string | null = null;
    await act(async () => {
      newPath = await result.current.duplicatePath("/p/ws/note.md");
    });

    expect(newPath).toBe("/p/ws/note copy.md");
    expect(invoke).toHaveBeenCalledWith("duplicate_path", {
      path: "/p/ws/note.md",
      root: "/p/ws",
    });
  });

  it("renamePath re-points an open tab whose file is the renamed entry", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        rename_path: async () => relinked("/p/ws/renamed.md"),
        read_directory: async () => [],
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    // A loose tab outside the renamed path must stay untouched.
    await act(async () => {
      await result.current.openFile("/q/loose.md");
    });
    await act(async () => {
      await result.current.openFile("/p/ws/note.md");
    });

    await act(async () => {
      await result.current.renamePath("/p/ws/note.md", "renamed");
    });

    const paths = result.current.tabs.map((t) => (t.kind === "file" ? t.file.path : null));
    expect(paths).toEqual(["/q/loose.md", "/p/ws/renamed.md"]);
    expect(invoke).toHaveBeenCalledWith("unwatch_file", { path: "/p/ws/note.md" });
    expect(invoke).toHaveBeenCalledWith("watch_file", { path: "/p/ws/renamed.md" });
  });

  it("renamePath relabels the tab of the renamed note", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ rename_path: async () => relinked("/p/ws/trip.md") }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/travel.md");
    });

    await act(async () => {
      await result.current.renamePath("/p/ws/travel.md", "trip");
    });

    renderTabStrip({ tabs: result.current.tabs });
    expect(screen.getByRole("button", { name: "trip.md" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "travel.md" })).not.toBeInTheDocument();
  });

  it("renamePath keeps the navigation history pointing at the renamed note", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        rename_path: async () => relinked("/p/ws/renamed.md"),
        read_directory: async () => [],
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/note.md");
    });
    await act(async () => {
      await result.current.openFile("/p/ws/other.md");
    });
    await act(async () => {
      await result.current.renamePath("/p/ws/note.md", "renamed");
    });

    await act(async () => {
      result.current.navigateBack();
    });
    expect(result.current.activeFile?.path).toBe("/p/ws/renamed.md");
    expect(result.current.tabs).toHaveLength(2);
  });

  it("renamePath still re-points the tab when the watcher hand-off fails", async () => {
    // Both the unwatch of the old path and the watch of the new path are
    // fire-and-forget; failures must not break the rename.
    let failWatchers = false;
    const boomWhenArmed = async () => {
      if (failWatchers) throw new Error("watcher gone");
      return undefined;
    };
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        rename_path: async () => relinked("/p/ws/renamed.md"),
        unwatch_file: boomWhenArmed,
        watch_file: boomWhenArmed,
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/note.md");
    });

    failWatchers = true;
    await act(async () => {
      await result.current.renamePath("/p/ws/note.md", "renamed");
    });

    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.path).toBe("/p/ws/renamed.md");
    }
  });

  it("movePath invokes move_path and returns the new path", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        move_path: async () => relinked("/p/ws/sub/note.md"),
        read_directory: async () => [],
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);

    let newPath: string | null = null;
    await act(async () => {
      newPath = await result.current.movePath("/p/ws/note.md", "/p/ws/sub");
    });

    expect(newPath).toBe("/p/ws/sub/note.md");
    expect(invoke).toHaveBeenCalledWith("move_path", {
      from: "/p/ws/note.md",
      toDir: "/p/ws/sub",
      root: "/p/ws",
      dryRun: false,
    });
  });

  it("movePath re-points open tabs inside the moved folder", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        move_path: async () => relinked("/p/ws/dest/sub"),
        read_directory: async () => [],
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/sub/a.md");
    });

    await act(async () => {
      await result.current.movePath("/p/ws/sub", "/p/ws/dest");
    });

    if (result.current.tabs[0].kind === "file") {
      expect(result.current.tabs[0].file.path).toBe("/p/ws/dest/sub/a.md");
    }
    expect(invoke).toHaveBeenCalledWith("unwatch_file", { path: "/p/ws/sub/a.md" });
    expect(invoke).toHaveBeenCalledWith("watch_file", { path: "/p/ws/dest/sub/a.md" });
  });

  it("movePath keeps the name on the tab of a note inside the moved folder", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ move_path: async () => relinked("/p/ws/dest/sub") }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/sub/a.md");
    });

    await act(async () => {
      await result.current.movePath("/p/ws/sub", "/p/ws/dest");
    });

    renderTabStrip({ tabs: result.current.tabs });
    // The tooltip is the tab's whole path.
    const tab = screen.getByTitle("/p/ws/dest/sub/a.md");
    expect(within(tab).getByRole("button", { name: "a.md" })).toBeInTheDocument();
  });

  it("movePath returns the original path on a no-op move", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        move_path: async () => relinked("/p/ws/note.md"),
        read_directory: async () => [],
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);

    let p: string | null = null;
    await act(async () => {
      p = await result.current.movePath("/p/ws/note.md", "/p/ws");
    });
    expect(p).toBe("/p/ws/note.md");
  });

  it("movePath prunes cached listings under the moved folder", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        move_path: async () => relinked("/p/ws/dest/sub"),
        read_directory: async (_cmd, args) => {
          const p = String(args?.path ?? "");
          if (p === "/p/ws")
            return [
              { name: "sub", path: "/p/ws/sub", isDirectory: true, modified: 0 },
              { name: "dest", path: "/p/ws/dest", isDirectory: true, modified: 0 },
            ];
          return [];
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.toggleExpand("/p/ws/sub");
    });

    await act(async () => {
      await result.current.movePath("/p/ws/sub", "/p/ws/dest");
    });

    expect(result.current.workspace?.nodes.has("/p/ws/sub")).toBe(false);
  });

  it("deletePath prunes only the deleted folder, keeping unrelated expanded siblings", async () => {
    vi.mocked(ask).mockResolvedValue(true);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        delete_path: trashed,
        read_directory: async (_cmd, args) => {
          const p = String(args?.path ?? "");
          if (p === "/p/ws")
            return [
              { name: "sub", path: "/p/ws/sub", isDirectory: true, modified: 0 },
              { name: "other", path: "/p/ws/other", isDirectory: true, modified: 0 },
            ];
          return [];
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    // Separate acts: each expand must commit (and refresh the workspace ref)
    // before the next one reads it.
    await act(async () => {
      await result.current.toggleExpand("/p/ws/sub");
    });
    await act(async () => {
      await result.current.toggleExpand("/p/ws/other");
    });

    await act(async () => {
      await result.current.deletePath("/p/ws/sub");
    });

    expect(result.current.workspace?.nodes.has("/p/ws/sub")).toBe(false);
    expect(result.current.workspace?.expanded.has("/p/ws/sub")).toBe(false);
    // The unrelated expanded sibling is kept (covers the "not inside" branch).
    expect(result.current.workspace?.expanded.has("/p/ws/other")).toBe(true);
  });

  it("deletePath copes with a path that has no name component", async () => {
    vi.mocked(ask).mockResolvedValue(true);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        delete_path: trashed,
        read_directory: async () => [],
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);

    let ok = false;
    await act(async () => {
      ok = await result.current.deletePath("/");
    });
    expect(ok).toBe(true);
  });

  it("deletePath tolerates an unwatch_file failure when closing the doomed tab", async () => {
    vi.mocked(ask).mockResolvedValue(true);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        delete_path: trashed,
        unwatch_file: async () => {
          throw new Error("watcher gone");
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/note.md");
    });

    let ok = false;
    await act(async () => {
      ok = await result.current.deletePath("/p/ws/note.md");
    });

    expect(ok).toBe(true);
    expect(result.current.tabs).toHaveLength(0);
  });

  it("rename/duplicate/move are no-ops when no workspace is open", async () => {
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    let r: string | null = "x";
    let d: string | null = "x";
    let mv: string | null = "x";
    await act(async () => {
      r = await result.current.renamePath("/p/ws/a.md", "b");
      d = await result.current.duplicatePath("/p/ws/a.md");
      mv = await result.current.movePath("/p/ws/a.md", "/p/ws/sub");
    });
    expect([r, d, mv]).toEqual([null, null, null]);
  });
});

describe("useTabs telling the user a file action failed", () => {
  const refuse: Invoker = async () => {
    throw "Refusing to write outside the workspace";
  };

  async function openWith(overrides: Partial<Record<string, Invoker>>) {
    vi.mocked(invoke).mockImplementation(makeInvoker(overrides) as typeof invoke);
    const onWorkspaceNotice = vi.fn();
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await openWorkspace(result);
    return { result, onWorkspaceNotice };
  }

  it.each<[string, string, (tabs: TabsHook["current"]) => Promise<string | null>, object]>([
    [
      "a note",
      "create_note",
      (tabs) => tabs.createNote("/p/ws/sub"),
      { key: "error.couldntCreate", values: { name: "sub" } },
    ],
    [
      "a folder at the root",
      "create_folder",
      (tabs) => tabs.createFolder("/p/ws"),
      { key: "error.couldntCreate", values: { name: "ws" } },
    ],
    [
      "a plugin's document",
      "create_document",
      (tabs) => tabs.createFromView(boardView(), "/p/ws/sub"),
      { key: "error.couldntCreate", values: { name: "sub" } },
    ],
    [
      "a duplicate",
      "duplicate_path",
      (tabs) => tabs.duplicatePath("/p/ws/link.md"),
      { key: "error.couldntDuplicate", values: { name: "link.md" } },
    ],
    [
      "a rename",
      "rename_path",
      (tabs) => tabs.renamePath("/p/ws/link.md", "trip"),
      { key: "error.couldntRename", values: { name: "link.md" } },
    ],
    [
      "a move",
      "move_path",
      (tabs) => tabs.movePath("/p/ws/link.md", "/p/ws/dest"),
      { key: "error.couldntMove", values: { name: "link.md" } },
    ],
  ])("says so once when the backend refuses %s", async (_case, command, run, notice) => {
    expectConsole(/Failed to (create an entry|duplicate|rename|move)/);
    const { result, onWorkspaceNotice } = await openWith({ [command]: refuse });

    let path: string | null = "unset";
    await act(async () => {
      path = await run(result.current);
    });

    expect(path).toBeNull();
    expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith(notice);
  });

  it("says so once when a confirmed rename or move then fails", async () => {
    expectConsole(/Failed to rename/, /Failed to move/);
    const failing: Invoker = async (_cmd, args) => {
      if (args?.dryRun)
        return relinked("/p/ws/x.md", { files: [{ path: "/p/ws/i.md", links: 1 }] });
      throw "Failed to move: Permission denied";
    };
    const { result, onWorkspaceNotice } = await openWith({
      rename_path: failing,
      move_path: failing,
    });

    await act(async () => {
      await result.current.renamePath("/p/ws/a.md", "x");
      await result.current.movePath("/p/ws/b.md", "/p/ws/dest");
    });

    expect(onWorkspaceNotice.mock.calls).toEqual([
      [{ key: "error.couldntRename", values: { name: "a.md" } }],
      [{ key: "error.couldntMove", values: { name: "b.md" } }],
    ]);
  });

  it("shows nothing when they work", async () => {
    const { result, onWorkspaceNotice } = await openWith({
      create_note: async () => "/p/ws/Untitled.md",
      duplicate_path: async () => "/p/ws/a copy.md",
      rename_path: renamesTo("/p/ws/b.md"),
      move_path: renamesTo("/p/ws/dest/b.md"),
    });

    await act(async () => {
      await result.current.createNote("/p/ws");
      await result.current.duplicatePath("/p/ws/a.md");
      await result.current.renamePath("/p/ws/a.md", "b");
      await result.current.movePath("/p/ws/b.md", "/p/ws/dest");
    });

    expect(onWorkspaceNotice).not.toHaveBeenCalled();
  });

  it("does not call a finished create or duplicate failed when its folder cannot be listed", async () => {
    expectConsole(/Failed to read directory/);
    const { result, onWorkspaceNotice } = await openWith({
      create_note: async () => "/p/ws/sub/Untitled.md",
      duplicate_path: async () => "/p/ws/sub/a copy.md",
      read_directory: async (_cmd, args) => {
        if (args?.path === "/p/ws/sub") throw "Permission denied";
        return [];
      },
    });

    const paths: (string | null)[] = [];
    await act(async () => {
      paths.push(await result.current.createNote("/p/ws/sub"));
      paths.push(await result.current.duplicatePath("/p/ws/sub/a.md"));
    });

    expect(paths).toEqual(["/p/ws/sub/Untitled.md", "/p/ws/sub/a copy.md"]);
    expect(onWorkspaceNotice).not.toHaveBeenCalled();
  });

  it("does not call a finished rename or move failed when a later step breaks", async () => {
    expectConsole(/Failed to rename/, /Failed to move/);
    // A report without its file list breaks the step after the entry has moved.
    const halfReported: Invoker = async (_cmd, args) =>
      args?.dryRun ? relinked("/p/ws/b.md") : { newPath: "/p/ws/b.md", stranded: [], failed: null };
    const { result, onWorkspaceNotice } = await openWith({
      rename_path: halfReported,
      move_path: halfReported,
    });

    await act(async () => {
      await result.current.renamePath("/p/ws/a.md", "b");
      await result.current.movePath("/p/ws/a.md", "/p/ws/dest");
    });

    expect(applied("rename_path")).toBe(true);
    expect(applied("move_path")).toBe(true);
    expect(onWorkspaceNotice).not.toHaveBeenCalled();
  });

  describe("creating the note a broken wikilink names", () => {
    async function createMissing(overrides: Partial<Record<string, Invoker>>) {
      const { result, onWorkspaceNotice } = await openWith(overrides);
      const wrapper = ({ children }: { children: ReactNode }) => (
        <TabsContext.Provider value={result.current as unknown as TabsContextValue}>
          {children}
        </TabsContext.Provider>
      );
      const { result: create } = renderHook(() => useCreateWikilinkNote(), { wrapper });
      await act(async () => {
        await create.current?.("Missing");
      });
      return { result, onWorkspaceNotice };
    }

    it("shows one message, and tries no rename, when the create fails", async () => {
      expectConsole(/Failed to create an entry/);
      const { onWorkspaceNotice } = await createMissing({
        create_note: refuse,
        rename_path: refuse,
      });

      expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith({
        key: "error.couldntCreate",
        values: { name: "ws" },
      });
      expect(invoke).not.toHaveBeenCalledWith("rename_path", expect.anything());
    });

    it("shows one message, and opens the untitled note, when only the rename fails", async () => {
      expectConsole(/Failed to rename/);
      const { result, onWorkspaceNotice } = await createMissing({
        create_note: async () => "/p/ws/Untitled.md",
        rename_path: refuse,
      });

      expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith({
        key: "error.couldntRename",
        values: { name: "Untitled.md" },
      });
      expect(fileOf(result).path).toBe("/p/ws/Untitled.md");
    });
  });
});

describe("useTabs link rewriting on rename and move", () => {
  const index = [{ path: "/p/ws/index.md", links: 2 }];

  it("asks before a rewrite and changes nothing when the user backs out", async () => {
    const confirmRelink = vi.fn(async () => false);
    const onWorkspaceNotice = vi.fn();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        rename_path: async () => relinked("/p/ws/trip.md", { files: index }),
        move_path: async () => relinked("/p/ws/dest/travel.md", { files: index }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() =>
      useTabs(defaultOptions({ confirmRelink, onWorkspaceNotice })),
    );
    await openWorkspace(result);

    let renamed: string | null = "unset";
    let moved: string | null = "unset";
    await act(async () => {
      renamed = await result.current.renamePath("/p/ws/travel.md", "trip");
      moved = await result.current.movePath("/p/ws/travel.md", "/p/ws/dest");
    });

    expect([renamed, moved]).toEqual([null, null]);
    expect(confirmRelink).toHaveBeenCalledWith({
      root: "/p/ws",
      files: index,
      stranded: [],
      unsaved: [],
    });
    expect(applied("rename_path")).toBe(false);
    expect(applied("move_path")).toBe(false);
    expect(onWorkspaceNotice).not.toHaveBeenCalled();
  });

  it.each<[string, (tabs: TabsHook["current"]) => Promise<string | null>, string, object]>([
    [
      "a rename to a name no link can spell",
      (tabs) => tabs.renamePath("/p/ws/travel.md", "C# notes"),
      "rename_path",
      { path: "/p/ws/travel.md", newName: "C# notes", extensions: [] },
    ],
    [
      "a move to where another note shadows it",
      (tabs) => tabs.movePath("/p/ws/Notes/travel.md", "/p/ws"),
      "move_path",
      { from: "/p/ws/Notes/travel.md", toDir: "/p/ws" },
    ],
    [
      "a rename to a type the index does not hold",
      (tabs) => tabs.renamePath("/p/ws/travel.md", "flow.excalidraw", ["excalidraw"]),
      "rename_path",
      { path: "/p/ws/travel.md", newName: "flow.excalidraw", extensions: ["excalidraw"] },
    ],
  ])("asks before %s breaks links and rewrites none", async (_case, relocate, command, args) => {
    const confirmRelink = vi.fn(async () => false);
    const writeFile = vi.fn(async () => {});
    const breaking = async () => relinked("/p/ws/landed.md", { stranded: index });
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        rename_path: breaking,
        move_path: breaking,
        write_file: writeFile,
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ confirmRelink })));
    await openWorkspace(result);

    let landed: string | null = "unset";
    await act(async () => {
      landed = await relocate(result.current);
    });

    expect(landed).toBeNull();
    expect(invoke).toHaveBeenCalledWith(command, { ...args, root: "/p/ws", dryRun: true });
    expect(confirmRelink).toHaveBeenCalledWith({
      root: "/p/ws",
      files: [],
      stranded: index,
      unsaved: [],
    });
    expect(applied("rename_path")).toBe(false);
    expect(applied("move_path")).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("saves only the files it rewrites once the links it breaks are accepted", async () => {
    const saved: unknown[] = [];
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        write_file: async (_cmd, args) => {
          saved.push(args?.path);
        },
        rename_path: async () =>
          relinked("/p/ws/flow.d2", {
            files: [{ path: "/p/ws/plan.md", links: 1 }],
            stranded: index,
          }),
      }) as typeof invoke,
    );
    const confirmRelink = vi.fn(async () => true);
    const onWorkspaceNotice = vi.fn();
    const { result } = renderHook(() =>
      useTabs(defaultOptions({ confirmRelink, onWorkspaceNotice })),
    );
    await openWorkspace(result);
    await openDirty(result, "/p/ws/index.md", "see [[travel]] and more");
    const reads = vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "read_file").length;

    let renamed: string | null = null;
    await act(async () => {
      renamed = await result.current.renamePath("/p/ws/travel.md", "flow.d2");
    });

    expect(renamed).toBe("/p/ws/flow.d2");
    expect(confirmRelink).toHaveBeenCalledWith({
      root: "/p/ws",
      files: [{ path: "/p/ws/plan.md", links: 1 }],
      stranded: index,
      unsaved: [],
    });
    expect(saved).toEqual([]);
    // The note with the broken links keeps what was typed, unsaved and not reloaded.
    expect(fileOf(result).editContent).toBe("see [[travel]] and more");
    expect(fileOf(result).dirty).toBe(true);
    const readsAfter = vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "read_file").length;
    expect(readsAfter).toBe(reads);
    // The prompt already said so.
    expect(onWorkspaceNotice).not.toHaveBeenCalled();
  });

  it("names the notes the move left with broken links the prompt did not list", async () => {
    const onWorkspaceNotice = vi.fn();
    // The save the rewrite asks for puts a link on disk that the preview did not read.
    let saved = false;
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        write_file: async () => {
          saved = true;
        },
        move_path: async (_cmd, args) => {
          const folder = args?.dryRun ? "/p/ws/Notes" : "/p/ws/.dest/Notes";
          const stranded = [{ path: `${folder}/day.md`, links: 1 }];
          if (saved) stranded.push({ path: "/p/ws/index.md", links: 1 });
          return relinked("/p/ws/.dest/Notes", { files: index, stranded });
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await openWorkspace(result);
    await openDirty(result, "/p/ws/index.md", "[t](Notes/t.md) [[t]]");

    await act(async () => {
      await result.current.movePath("/p/ws/Notes", "/p/ws/.dest");
    });

    expect(saved).toBe(true);
    expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith(
      { key: "notice.relinkStranded", values: { files: "index.md" } },
      { persistent: true },
    );
  });

  it("names each note with unlisted broken links by its path in the workspace", async () => {
    const onWorkspaceNotice = vi.fn();
    const stranded = [
      { path: "/p/ws/2025/index.md", links: 1 },
      { path: "/p/ws/2026/index.md", links: 1 },
    ];
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        rename_path: async (_cmd, args) =>
          relinked("/p/ws/flow.d2", { stranded: args?.dryRun ? [] : stranded }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await openWorkspace(result);

    await act(async () => {
      await result.current.renamePath("/p/ws/travel.md", "flow.d2");
    });

    expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith(
      { key: "notice.relinkStranded", values: { files: "2025/index.md, 2026/index.md" } },
      { persistent: true },
    );
  });

  it("drops a rename confirmed after the workspace changed behind the prompt", async () => {
    let switchWorkspace: () => Promise<unknown> = async () => {};
    const confirmRelink = vi.fn(async () => {
      await switchWorkspace();
      return true;
    });
    const onWorkspaceNotice = vi.fn();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        rename_path: async () => relinked("/p/ws/trip.md", { files: index }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() =>
      useTabs(defaultOptions({ confirmRelink, onWorkspaceNotice })),
    );
    await openWorkspace(result);
    switchWorkspace = () => result.current.openFolder("/p/other");

    let renamed: string | null = "unset";
    await act(async () => {
      renamed = await result.current.renamePath("/p/ws/travel.md", "trip");
    });

    expect(renamed).toBeNull();
    expect(applied("rename_path")).toBe(false);
    expect(onWorkspaceNotice).not.toHaveBeenCalled();
    expect(result.current.workspace?.root).toBe("/p/other");
  });

  it("renames without asking when nothing links to the note", async () => {
    const confirmRelink = vi.fn(async () => true);
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ rename_path: async () => relinked("/p/ws/trip.md") }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ confirmRelink })));
    await openWorkspace(result);

    await act(async () => {
      await result.current.renamePath("/p/ws/travel.md", "trip");
    });

    expect(confirmRelink).not.toHaveBeenCalled();
    expect(applied("rename_path")).toBe(true);
  });

  it("saves an affected tab before the rewrite, then reloads it and refreshes the index", async () => {
    let disk = "see [[travel]]";
    const steps: string[] = [];
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => disk,
        write_file: async (_cmd, args) => {
          steps.push("save");
          disk = String(args?.content);
        },
        rename_path: async (_cmd, args) => {
          steps.push(args?.dryRun ? "preview" : "apply");
          if (!args?.dryRun) disk = disk.replace("[[travel]]", "[[trip]]");
          return relinked("/p/ws/trip.md", { files: [{ path: "/p/ws/index.md", links: 1 }] });
        },
        vault_snapshot: async () => {
          steps.push("index");
          return vaultSnapshot();
        },
      }) as typeof invoke,
    );
    const confirmRelink = vi.fn(async () => true);
    const { result } = renderHook(() => useTabs(defaultOptions({ confirmRelink })));
    await openWorkspace(result);
    await openDirty(result, "/p/ws/index.md", "see [[travel]] and more");
    steps.length = 0;

    await act(async () => {
      await result.current.renamePath("/p/ws/travel.md", "trip");
    });

    expect(confirmRelink).toHaveBeenCalledWith({
      root: "/p/ws",
      files: [{ path: "/p/ws/index.md", links: 1 }],
      stranded: [],
      unsaved: ["/p/ws/index.md"],
    });
    expect(steps).toEqual(["preview", "save", "apply", "index"]);
    await waitFor(() => expect(fileOf(result).editContent).toBe("see [[trip]] and more"));
    expect(fileOf(result).content).toBe("see [[trip]] and more");
    expect(fileOf(result).dirty).toBe(false);
  });

  it("saves an edit made during the save before the rewrite, then rewrites", async () => {
    const steps: string[] = [];
    const started = deferred();
    const release = deferred();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        write_file: async (_cmd, args) => {
          steps.push(`save ${args?.content}`);
          if (steps.length > 2) return;
          started.resolve();
          await release.promise;
        },
        rename_path: async (_cmd, args) => {
          steps.push(args?.dryRun ? "preview" : "apply");
          return relinked("/p/ws/trip.md", { files: index });
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await openDirty(result, "/p/ws/index.md", "typed");
    const tabId = result.current.tabs[0].id;

    let renaming: Promise<string | null> | undefined;
    await act(async () => {
      renaming = result.current.renamePath("/p/ws/travel.md", "trip");
      await started.promise;
    });
    act(() => {
      result.current.updateEditContent(tabId, "typed more");
    });
    await act(async () => {
      release.resolve();
      await renaming;
    });

    expect(steps).toEqual(["preview", "save typed", "save typed more", "apply"]);
  });

  it("renames a note whose own links it rewrites after saving it, without waiting on itself", async () => {
    const steps: string[] = [];
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        write_file: async (_cmd, args) => {
          steps.push(`save ${args?.content}`);
        },
        rename_path: async (_cmd, args) => {
          steps.push(args?.dryRun ? "preview" : "apply");
          return relinked("/p/ws/trip.md", { files: [{ path: "/p/ws/travel.md", links: 1 }] });
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await openDirty(result, "/p/ws/travel.md", "typed");

    let renamed: string | null = null;
    await act(async () => {
      renamed = await result.current.renamePath("/p/ws/travel.md", "trip");
    });

    expect(renamed).toBe("/p/ws/trip.md");
    expect(steps).toEqual(["preview", "save typed", "apply"]);
    expect(fileOf(result).path).toBe("/p/ws/trip.md");
  });

  it("moves a folder only once the writes of every open note inside it have finished", async () => {
    const { writeFile, started, release } = holdWrites(2, {
      move_path: renamesTo("/p/ws/dest/sub"),
    });
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/sub/a.md");
      await result.current.openFile("/p/ws/sub/b.md");
    });
    const ids = result.current.tabs.map((tab) => tab.id);
    act(() => {
      for (const id of ids) {
        result.current.setTabMode(id, EDITOR_MODE.edit);
        result.current.updateEditContent(id, "typed");
      }
    });

    let saving: Promise<boolean[]> | undefined;
    await act(async () => {
      saving = Promise.all(ids.map((id) => result.current.saveDocument(id)));
      await Promise.all([started[0].promise, started[1].promise]);
    });
    let moving: Promise<string | null> | undefined;
    await deliver(() => {
      moving = result.current.movePath("/p/ws/sub", "/p/ws/dest");
    });
    await deliver(() => release[0].resolve());

    // Moved now, b.md's write could open its old path after the folder left it.
    expect(applied("move_path")).toBe(false);

    await act(async () => {
      release[1].resolve();
      await Promise.all([saving, moving]);
    });

    expect(applied("move_path")).toBe(true);
    expect(writesOf(writeFile)).toEqual([
      { path: "/p/ws/sub/a.md", content: "typed" },
      { path: "/p/ws/sub/b.md", content: "typed" },
    ]);
    expect(fileOf(result, 0).path).toBe("/p/ws/dest/sub/a.md");
    expect(fileOf(result, 1).path).toBe("/p/ws/dest/sub/b.md");
    expect(fileOf(result, 0).dirty).toBe(false);
    expect(fileOf(result, 1).dirty).toBe(false);
  });

  it("does not rename when an affected tab cannot be saved", async () => {
    expectConsole(/Auto-save failed/);
    const onWorkspaceNotice = vi.fn();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        write_file: async () => {
          throw new Error("disk full");
        },
        rename_path: async () => relinked("/p/ws/trip.md", { files: index }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await openWorkspace(result);
    await openDirty(result, "/p/ws/index.md", "typed");

    let renamed: string | null = "unset";
    await act(async () => {
      renamed = await result.current.renamePath("/p/ws/travel.md", "trip");
    });

    expect(renamed).toBeNull();
    expect(applied("rename_path")).toBe(false);
    expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith(
      { key: "notice.saveFailed", values: { name: "index.md" } },
      { persistent: true },
    );
    expect(fileOf(result).dirty).toBe(true);
  });

  it("reloads the moved note itself when its own links were rewritten", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async (_cmd, args) =>
          args?.path === "/p/ws/dest/travel.md" ? "![map](../map.png)" : "![map](map.png)",
        move_path: async () =>
          relinked("/p/ws/dest/travel.md", {
            files: [{ path: "/p/ws/dest/travel.md", links: 1 }],
          }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/travel.md");
    });

    await act(async () => {
      await result.current.movePath("/p/ws/travel.md", "/p/ws/dest");
    });

    await waitFor(() => expect(fileOf(result).content).toBe("![map](../map.png)"));
    expect(fileOf(result).path).toBe("/p/ws/dest/travel.md");
  });

  it("keeps the new name on the tab when the renamed note itself is reloaded", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async (_cmd, args) =>
          args?.path === "/p/ws/trip.md" ? "see [[plans]], rewritten" : "see [[plans]]",
        rename_path: async () =>
          relinked("/p/ws/trip.md", { files: [{ path: "/p/ws/trip.md", links: 1 }] }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/travel.md");
    });

    await act(async () => {
      await result.current.renamePath("/p/ws/travel.md", "trip");
    });

    // The reload reached the tab by its id, at the path it has now.
    await waitFor(() => expect(fileOf(result).content).toBe("see [[plans]], rewritten"));
    renderTabStrip({ tabs: result.current.tabs });
    expect(screen.getByRole("button", { name: "trip.md" })).toBeInTheDocument();
  });

  it("reloads what another program wrote right after the rewrite", async () => {
    let disk = "see [[travel]]";
    const fileChanged = captureListener("file-changed");
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => disk,
        rename_path: async (_cmd, args) => {
          if (!args?.dryRun) disk = "see [[trip]]";
          return relinked("/p/ws/trip.md", { files: index });
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ autoReload: true })));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/index.md");
    });
    await act(async () => {
      await result.current.renamePath("/p/ws/travel.md", "trip");
    });
    await waitFor(() => expect(fileOf(result).content).toBe("see [[trip]]"));

    // A sync client pulls a newer copy while the rewrite is still recent.
    disk = "see [[trip]] and [[plans]]";
    await changeOnDisk(fileChanged, "/p/ws/index.md");

    expect(fileOf(result).content).toBe("see [[trip]] and [[plans]]");
  });

  it("does not apply a watcher read of a rewritten file that began before the rewrite", async () => {
    const staleRead = deferred<string>();
    // The last read is the overtaken one repeated: it finds the rewritten text.
    const reads = ["see [[travel]]", staleRead.promise, "see [[trip]]", "see [[trip]]"];
    const fileChanged = captureListener("file-changed");
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => reads.shift(),
        rename_path: async () => relinked("/p/ws/trip.md", { files: index }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ autoReload: true })));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/index.md");
    });

    // The watcher's read is still out when the rename rewrites the file.
    await changeOnDisk(fileChanged, "/p/ws/index.md");
    await act(async () => {
      await result.current.renamePath("/p/ws/travel.md", "trip");
    });
    await waitFor(() => expect(fileOf(result).content).toBe("see [[trip]]"));
    await deliver(() => staleRead.resolve("see [[travel]]"));

    expect(fileOf(result).content).toBe("see [[trip]]");
    expect(reads).toHaveLength(0);
  });

  it("does not apply a watcher read that arrives before the rewrite's own reload", async () => {
    const staleRead = deferred<string>();
    const ownReload = deferred<string>();
    const readAgain = deferred<string>();
    const reads = ["see [[travel]]", staleRead.promise, ownReload.promise, readAgain.promise];
    const fileChanged = captureListener("file-changed");
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async () => reads.shift(),
        rename_path: async () => relinked("/p/ws/trip.md", { files: index }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ autoReload: true })));
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile("/p/ws/index.md");
    });

    await changeOnDisk(fileChanged, "/p/ws/index.md");
    let renaming: Promise<string | null> | undefined;
    act(() => {
      renaming = result.current.renamePath("/p/ws/travel.md", "trip");
    });
    await waitFor(() => expect(reads).toHaveLength(1));
    // No newer read has landed yet, so only the mark on the rewritten file keeps this one out.
    await deliver(() => staleRead.resolve("theirs"));
    expect(fileOf(result).content).toBe("see [[travel]]");
    expect(reads).toHaveLength(0);

    await act(async () => {
      ownReload.resolve("see [[trip]]");
      await renaming;
    });
    expect(fileOf(result).content).toBe("see [[trip]]");

    // The overtaken read, repeated, finds the rewritten text and changes nothing.
    const tabs = result.current.tabs;
    await deliver(() => readAgain.resolve("see [[trip]]"));
    expect(result.current.tabs).toBe(tabs);
  });

  it("names the file a rewrite stopped at, over any other notice, and reads back only open files", async () => {
    const onWorkspaceNotice = vi.fn();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        move_path: async (_cmd, args) =>
          relinked("/p/ws/dest/travel.md", {
            files: [{ path: "/p/ws/a.md", links: 1 }],
            stranded: args?.dryRun ? [] : [{ path: "/p/ws/a.md", links: 1 }],
            failed: { path: "/p/ws/notes/b.md", error: "Access is denied." },
          }),
      }) as typeof invoke,
    );
    expectConsole(/Failed to update links/);
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await openWorkspace(result);

    let moved: string | null = null;
    await act(async () => {
      moved = await result.current.movePath("/p/ws/travel.md", "/p/ws/dest");
    });

    expect(moved).toBe("/p/ws/dest/travel.md");
    expect(onWorkspaceNotice).toHaveBeenCalledExactlyOnceWith(
      { key: "notice.relinkFailed", values: { name: "b.md" } },
      { persistent: true },
    );
    expect(invoke).not.toHaveBeenCalledWith("read_file", { path: "/p/ws/a.md" });
  });

  it("returns null when the backend refuses a rename or a move", async () => {
    const refuse = async () => {
      throw new Error("Refusing to write outside the workspace");
    };
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ rename_path: refuse, move_path: refuse }) as typeof invoke,
    );
    expectConsole(/Failed to rename/, /Failed to move/);
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await openWorkspace(result);

    let renamed: string | null = "unset";
    let moved: string | null = "unset";
    await act(async () => {
      renamed = await result.current.renamePath("/p/ws/travel.md", "trip");
      moved = await result.current.movePath("/p/ws/travel.md", "/p/ws/dest");
    });

    expect([renamed, moved]).toEqual([null, null]);
  });
});

describe("useTabs reloads across a rename or move", () => {
  const NOTE = "/p/ws/note.md";
  const RENAMED = "/p/ws/renamed.md";

  /**
   * A disk that keeps what the app writes, and where a rename or move really
   * moves `from` to `to`, so a read of an old path fails. `onMoved` runs before
   * the command answers, which is when the watcher reports the move.
   */
  function movableDisk(
    files: Record<string, string>,
    from: string,
    to: string,
    onMoved = () => {},
  ) {
    const disk = new Map(Object.entries(files));
    const relocate = async (_cmd: string, args?: Record<string, unknown>) => {
      if (args?.dryRun) return relinked(to);
      for (const [path, body] of [...disk]) {
        if (!isPathInside(path, from)) continue;
        disk.delete(path);
        disk.set(movedPath(path, from, to), body);
      }
      onMoved();
      return relinked(to);
    };
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_file: async (_cmd, args) => {
          const body = disk.get(String(args?.path));
          if (body === undefined) throw new Error("No such file");
          return body;
        },
        write_file: async (_cmd, args) => {
          disk.set(String(args?.path), String(args?.content));
        },
        rename_path: relocate,
        move_path: relocate,
      }) as typeof invoke,
    );
    return disk;
  }

  type FileChanged = ReturnType<typeof captureListener<"file-changed">>;

  /** Report a change to each path, then run `action` before the debounce can end. */
  async function reportThen(
    fileChanged: FileChanged,
    paths: string[],
    action: () => Promise<unknown>,
  ) {
    // One act: no timer can fire between the report and the action, however slow the run.
    await act(async () => {
      for (const path of paths) fileChanged.handler?.({ payload: path });
      await action();
    });
  }

  async function waitOutDebounce() {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 350));
    });
  }

  async function openNote() {
    const { result } = renderHook(() =>
      useTabs(defaultOptions({ autoReload: true, autoSave: false })),
    );
    await openWorkspace(result);
    await act(async () => {
      await result.current.openFile(NOTE);
    });
    return { result, tabId: result.current.tabs[0].id };
  }

  it.each([
    ["renamed", RENAMED, (tabs: TabsHook) => tabs.current.renamePath(NOTE, "renamed")],
    ["moved", "/p/ws/dest/note.md", (tabs: TabsHook) => tabs.current.movePath(NOTE, "/p/ws/dest")],
  ])("reloads a tab %s before its reported change was read", async (_how, newPath, relocate) => {
    const disk = movableDisk({ [NOTE]: "v1" }, NOTE, newPath);
    const fileChanged = captureListener("file-changed");
    const { result } = await openNote();

    disk.set(NOTE, "v2");
    await reportThen(fileChanged, [NOTE], () => relocate(result));
    await waitOutDebounce();

    expect(fileOf(result)).toMatchObject({ path: newPath, content: "v2" });
  });

  it("reloads each tab of a folder moved before their reported changes were read", async () => {
    const inFolder = ["/p/ws/dir/a.md", "/p/ws/dir/b.md"];
    const disk = movableDisk(
      { [inFolder[0]]: "a1", [inFolder[1]]: "b1", "/p/ws/c.md": "c1" },
      "/p/ws/dir",
      "/p/ws/dest/dir",
    );
    const fileChanged = captureListener("file-changed");
    const { result } = renderHook(() => useTabs(defaultOptions({ autoReload: true })));
    await openWorkspace(result);
    for (const path of [...inFolder, "/p/ws/c.md"]) {
      await act(async () => {
        await result.current.openFile(path);
      });
    }

    disk.set(inFolder[0], "a2");
    disk.set(inFolder[1], "b2");
    // Never reported, so the tab outside the folder must not pick this up.
    disk.set("/p/ws/c.md", "c2");
    await reportThen(fileChanged, inFolder, () =>
      result.current.movePath("/p/ws/dir", "/p/ws/dest"),
    );
    await waitOutDebounce();

    expect(fileOf(result, 0)).toMatchObject({ path: "/p/ws/dest/dir/a.md", content: "a2" });
    expect(fileOf(result, 1)).toMatchObject({ path: "/p/ws/dest/dir/b.md", content: "b2" });
    expect(fileOf(result, 2)).toMatchObject({ path: "/p/ws/c.md", content: "c1" });
  });

  it("keeps the reload owed to a renamed tab when its old path reports the rename", async () => {
    const disk = movableDisk({ [NOTE]: "v1" }, NOTE, RENAMED);
    const fileChanged = captureListener("file-changed");
    const { result } = await openNote();

    disk.set(NOTE, "v2");
    await reportThen(fileChanged, [NOTE], () => result.current.renamePath(NOTE, "renamed"));
    // The watcher reports a rename as a change to the path it was watching.
    await changeOnDisk(fileChanged, NOTE);

    expect(fileOf(result)).toMatchObject({ path: RENAMED, content: "v2" });
  });

  it("keeps the undo stack when a rename's own report re-reads unchanged text", async () => {
    const fileChanged = captureListener("file-changed");
    // The report arrives while the tab is still on its old path, as it does in the app.
    movableDisk({ [NOTE]: "- [ ] task" }, NOTE, RENAMED, () =>
      fileChanged.handler?.({ payload: NOTE }),
    );
    const { result, tabId } = await openNote();
    await act(async () => {
      await result.current.toggleTask(tabId, 1);
    });

    await act(async () => {
      await result.current.renamePath(NOTE, "renamed");
    });
    await waitOutDebounce();
    expect(invoke).toHaveBeenCalledWith("read_file", { path: RENAMED });
    await act(async () => {
      await result.current.undoEdit(tabId);
    });

    expect(fileOf(result)).toMatchObject({ path: RENAMED, content: "- [ ] task" });
  });

  it("reloads another program's write after a save when the tab is renamed before the read", async () => {
    const disk = movableDisk({ [NOTE]: "v1" }, NOTE, RENAMED);
    const fileChanged = captureListener("file-changed");
    const { result, tabId } = await openNote();
    act(() => {
      result.current.setTabMode(tabId, EDITOR_MODE.edit);
      result.current.updateEditContent(tabId, "mine");
    });
    await act(async () => {
      await result.current.saveDocument(tabId);
    });
    expect(disk.get(NOTE)).toBe("mine");

    // A formatter rewrites the file as soon as the save lands, and the note is renamed at once.
    disk.set(NOTE, "theirs");
    await reportThen(fileChanged, [NOTE], () => result.current.renamePath(NOTE, "renamed"));
    await waitOutDebounce();

    expect(fileOf(result)).toMatchObject({
      path: RENAMED,
      content: "theirs",
      editContent: "theirs",
      dirty: false,
    });
  });

  it("reads nothing for a tab renamed to an image before the debounce ended", async () => {
    const disk = movableDisk({ [NOTE]: "v1" }, NOTE, "/p/ws/note.png");
    const fileChanged = captureListener("file-changed");
    const { result } = await openNote();

    disk.set(NOTE, "v2");
    await reportThen(fileChanged, [NOTE], () => result.current.renamePath(NOTE, "note.png"));
    await waitOutDebounce();

    expect(fileOf(result).path).toBe("/p/ws/note.png");
    expect(invoke).not.toHaveBeenCalledWith("read_file", { path: "/p/ws/note.png" });
  });
});
