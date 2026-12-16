import { invoke } from "@tauri-apps/api/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GRAPH_TAB_VIEW, type Tab } from "@/lib/tabs";
import type { ScanStatus } from "@/lib/workspaceScan";
import { getWorkspaceSession } from "@/lib/workspaceSession";
import {
  defaultOptions,
  fileScan,
  makeInvoker,
  resetTabsMocks,
  vaultSnapshot,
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

const BOARD = "notes/board";
const viewsOf = (tabs: Tab[]) => tabs.map((tab) => (tab.kind === "plugin" ? tab.view : "(file)"));

describe("useTabs plugin tabs", () => {
  async function openWorkspace(over: Partial<Parameters<typeof useTabs>[0]> = {}) {
    const { result } = renderHook(() => useTabs(defaultOptions(over)));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("/p/ws");
    });
    return result;
  }

  it("openPluginTab creates and activates a tab of the view for the workspace", async () => {
    const result = await openWorkspace();
    act(() => result.current.openPluginTab(BOARD));
    expect(result.current.tabs).toEqual([
      { id: expect.any(String), kind: "plugin", view: BOARD, root: "/p/ws", file: null },
    ]);
    expect(result.current.activeTab).toBe(result.current.tabs[0]);
  });

  it("openPluginTab re-activates the view's tab instead of duplicating it", async () => {
    const result = await openWorkspace();
    act(() => result.current.openPluginTab(BOARD));
    const boardId = result.current.activeTabId;
    await act(async () => {
      await result.current.openFile("/p/ws/note.md");
    });
    expect(result.current.activeTab?.kind).toBe("file");
    act(() => result.current.openPluginTab(BOARD));
    expect(viewsOf(result.current.tabs)).toEqual([BOARD, "(file)"]);
    expect(result.current.activeTabId).toBe(boardId);
  });

  it("openPluginTab from the view's own active tab keeps it active", async () => {
    const result = await openWorkspace();
    act(() => result.current.openPluginTab(BOARD));
    const boardId = result.current.activeTabId;
    act(() => result.current.openPluginTab(BOARD));
    expect(result.current.activeTabId).toBe(boardId);
    expect(result.current.tabs).toHaveLength(1);
  });

  it("gives each view a tab of its own", async () => {
    const result = await openWorkspace();
    act(() => result.current.openPluginTab(BOARD));
    act(() => result.current.openPluginTab(GRAPH_TAB_VIEW));
    expect(viewsOf(result.current.tabs)).toEqual([BOARD, GRAPH_TAB_VIEW]);
    expect(result.current.activeTab).toBe(result.current.tabs[1]);
  });

  it("openPluginTab is a no-op without an open workspace", async () => {
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    act(() => result.current.openPluginTab(BOARD));
    expect(result.current.tabs).toHaveLength(0);
  });

  it("openPluginTab with an explicit root requires it to match the workspace", async () => {
    const result = await openWorkspace();
    act(() => result.current.openPluginTab(BOARD, "/elsewhere"));
    expect(result.current.tabs).toHaveLength(0);
    act(() => result.current.openPluginTab(BOARD, "/p/ws"));
    expect(viewsOf(result.current.tabs)).toEqual([BOARD]);
  });

  it("a plugin tab exposes the window-level workspace index", async () => {
    const snapshot = vaultSnapshot(["/p/ws/a.md", "/p/ws/b.md"], {
      graph: {
        nodes: [
          { id: "/p/ws/a.md", label: "a", degree: 1, orphan: false },
          { id: "/p/ws/b.md", label: "b", degree: 1, orphan: false },
        ],
        edges: [{ source: "/p/ws/a.md", target: "/p/ws/b.md" }],
      },
    });
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        list_markdown_files: async () => fileScan(["/p/ws/a.md", "/p/ws/b.md"]),
        vault_refresh: async () => snapshot,
      }) as typeof invoke,
    );
    const result = await openWorkspace();
    await waitFor(() => expect(result.current.workspaceFiles).toHaveLength(2));

    act(() => result.current.openPluginTab(BOARD));
    expect(result.current.activeTab?.kind).toBe("plugin");
    expect(result.current.workspaceFiles).toEqual(["/p/ws/a.md", "/p/ws/b.md"]);
    expect(result.current.snapshot.graph.edges).toEqual([
      { source: "/p/ws/a.md", target: "/p/ws/b.md" },
    ]);
  });

  it("indexes note metadata on open and drops it on close", async () => {
    const note = {
      path: "/p/ws/a.md",
      title: "A",
      tags: ["work"],
      fields: { status: "draft" },
    };
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        vault_refresh: async () => vaultSnapshot(["/p/ws/a.md"], { notes: [note] }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("/p/ws");
    });

    await waitFor(() => expect(result.current.snapshot.notes).toEqual([note]));

    await act(async () => {
      await result.current.closeWorkspace();
    });
    expect(result.current.snapshot.notes).toEqual([]);
  });

  it("a depth-truncated scan surfaces the depth notice", async () => {
    const status: ScanStatus = { truncated: true, reason: "depthLimit", limit: 32 };
    const onWorkspaceNotice = vi.fn();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ vault_refresh: async () => vaultSnapshot([], { status }) }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("/p/ws");
    });

    await waitFor(() => expect(result.current.indexStatus.vault).toEqual(status));
    expect(onWorkspaceNotice).toHaveBeenCalledWith(
      { key: "notice.indexIncompleteDepth", values: { limit: "32" } },
      { persistent: true },
    );
  });

  it("a file-limit truncated scan sets the status and fires a persistent notice", async () => {
    const status: ScanStatus = { truncated: true, reason: "fileLimit", limit: 2 };
    const onWorkspaceNotice = vi.fn();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        vault_refresh: async () => vaultSnapshot(["/p/ws/a.md"], { status }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("/p/ws");
    });

    await waitFor(() => expect(result.current.indexStatus.vault).toEqual(status));
    expect(onWorkspaceNotice).toHaveBeenCalledTimes(1);
    expect(onWorkspaceNotice).toHaveBeenCalledWith(
      { key: "notice.indexIncompleteFiles", values: { limit: "2" } },
      { persistent: true },
    );
  });

  it("falls back to a zero limit in the notice when the scan status carries none", async () => {
    const onWorkspaceNotice = vi.fn();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        vault_refresh: async () =>
          vaultSnapshot([], { status: { truncated: true, reason: "fileLimit", limit: null } }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("/p/ws");
    });

    await waitFor(() =>
      expect(onWorkspaceNotice).toHaveBeenCalledWith(
        { key: "notice.indexIncompleteFiles", values: { limit: "0" } },
        { persistent: true },
      ),
    );
  });

  it("switching workspaces re-fires the notice for the new workspace", async () => {
    const status: ScanStatus = { truncated: true, reason: "fileLimit", limit: 10 };
    const onWorkspaceNotice = vi.fn();
    vi.mocked(invoke).mockImplementation(
      makeInvoker({ vault_refresh: async () => vaultSnapshot([], { status }) }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("/p/a");
    });
    await waitFor(() => expect(onWorkspaceNotice).toHaveBeenCalledTimes(1));

    // The second workspace truncates identically; the reset on switch means it
    // still notifies.
    await act(async () => {
      await result.current.openFolder("/p/b");
    });
    await waitFor(() => expect(onWorkspaceNotice).toHaveBeenCalledTimes(2));
  });

  it("closeWorkspace resets the index status to complete", async () => {
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        vault_refresh: async () =>
          vaultSnapshot(["/p/ws/a.md"], {
            status: { truncated: true, reason: "fileLimit", limit: 1 },
          }),
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("/p/ws");
    });
    await waitFor(() => expect(result.current.indexStatus.vault.truncated).toBe(true));

    await act(async () => {
      await result.current.closeWorkspace();
    });
    expect(result.current.indexStatus.vault.truncated).toBe(false);
  });

  it("closeWorkspace closes the workspace's plugin tabs", async () => {
    const result = await openWorkspace();
    act(() => result.current.openPluginTab(BOARD));
    await act(async () => {
      await result.current.closeWorkspace();
    });
    expect(result.current.tabs).toHaveLength(0);
    expect(result.current.activeTabId).toBeNull();
  });

  it("closing a plugin tab keeps the workspace open", async () => {
    const result = await openWorkspace();
    act(() => result.current.openPluginTab(BOARD));
    await act(async () => {
      await result.current.closeTab(result.current.activeTabId as string);
    });
    expect(result.current.tabs).toHaveLength(0);
    expect(result.current.workspace?.root).toBe("/p/ws");
  });

  it("keeps a plugin tab in the workspace's session and restores it", async () => {
    const onSettingsChange = vi.fn();
    const result = await openWorkspace({ onSettingsChange });
    act(() => result.current.openPluginTab(BOARD));
    await waitFor(() => {
      const calls = onSettingsChange.mock.calls.filter((c) => c[0] === "behavior.openTabs");
      const last = calls[calls.length - 1]?.[1];
      // The global key keeps only the pointer; the plugin tab is snapshot state.
      expect(last).toEqual([expect.objectContaining({ kind: "folder", path: "/p/ws" })]);
    });
    await waitFor(async () => {
      const session = await getWorkspaceSession("/p/ws");
      expect(session?.tabs).toEqual([{ kind: "plugin", path: "/p/ws", view: BOARD }]);
    });

    const { result: restored } = renderHook(() =>
      useTabs(defaultOptions({ openTabs: [{ kind: "folder", path: "/p/ws" }] })),
    );
    await waitFor(() => expect(restored.current.initializing).toBe(false));
    await waitFor(() => expect(viewsOf(restored.current.tabs)).toEqual([BOARD]));
    expect(restored.current.activeTab?.kind).toBe("plugin");
  });

  it("restores a graph tab an older build saved as the graph plugin's tab", async () => {
    const { result } = renderHook(() =>
      useTabs(
        defaultOptions({
          openTabs: [
            { kind: "folder", path: "/p/ws" },
            { kind: "graph", path: "/p/ws" },
          ],
          activeTabPath: "/p/ws",
        }),
      ),
    );
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await waitFor(() => expect(viewsOf(result.current.tabs)).toEqual([GRAPH_TAB_VIEW]));
    expect(result.current.workspace?.root).toBe("/p/ws");
    expect(result.current.activeTab?.kind).toBe("plugin");
  });

  it("skips restoring a graph tab when no workspace entry is present", async () => {
    const { result } = renderHook(() =>
      useTabs(
        defaultOptions({
          openTabs: [{ kind: "graph", path: "/p/ws" }],
        }),
      ),
    );
    await waitFor(() => expect(result.current.initializing).toBe(false));
    expect(result.current.tabs).toHaveLength(0);
    expect(result.current.workspace).toBeNull();
  });

  it("skips restoring a graph tab whose root doesn't match the workspace", async () => {
    const { result } = renderHook(() =>
      useTabs(
        defaultOptions({
          openTabs: [
            { kind: "folder", path: "/p/ws" },
            { kind: "graph", path: "/p/other" },
          ],
        }),
      ),
    );
    await waitFor(() => expect(result.current.initializing).toBe(false));
    expect(result.current.workspace?.root).toBe("/p/ws");
    expect(result.current.tabs).toHaveLength(0);
  });
});

describe("useTabs plugin tabs and their views", () => {
  interface Props {
    tabViews: ReadonlySet<string>;
    pluginsReady: boolean;
  }

  async function openWorkspaceWith(initialProps: Props) {
    const hook = renderHook(
      ({ tabViews, pluginsReady }: Props) => useTabs(defaultOptions({ tabViews, pluginsReady })),
      { initialProps },
    );
    await waitFor(() => expect(hook.result.current.initializing).toBe(false));
    await act(async () => {
      await hook.result.current.openFolder("/p/ws");
    });
    return hook;
  }

  it("keeps the tab of a registered view", async () => {
    const { result } = await openWorkspaceWith({ tabViews: new Set([BOARD]), pluginsReady: true });
    act(() => result.current.openPluginTab(BOARD));
    expect(viewsOf(result.current.tabs)).toEqual([BOARD]);
  });

  it("closes a tab whose view is not registered", async () => {
    const { result } = await openWorkspaceWith({ tabViews: new Set(), pluginsReady: true });
    act(() => result.current.openPluginTab(BOARD));
    expect(result.current.tabs).toHaveLength(0);
  });

  it("restores a session without the tab of a view that is off, and saves it that way", async () => {
    const all = await openWorkspaceWith({ tabViews: new Set([BOARD]), pluginsReady: true });
    await act(async () => {
      await all.result.current.openFile("/p/ws/note.md");
    });
    act(() => all.result.current.openPluginTab(BOARD));
    await waitFor(async () => {
      const session = await getWorkspaceSession("/p/ws");
      expect(session?.tabs.map((tab) => tab.kind)).toEqual(["file", "plugin"]);
    });
    all.unmount();

    const { result } = renderHook(() =>
      useTabs(
        defaultOptions({
          openTabs: [{ kind: "folder", path: "/p/ws" }],
          activeTabPath: "/p/ws",
          tabViews: new Set<string>(),
        }),
      ),
    );
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await waitFor(() => expect(viewsOf(result.current.tabs)).toEqual(["(file)"]));
    expect(result.current.activeFile?.path).toBe("/p/ws/note.md");
    await waitFor(async () => {
      const session = await getWorkspaceSession("/p/ws");
      expect(session?.tabs).toEqual([{ kind: "file", path: "/p/ws/note.md" }]);
    });
  });

  it("closes the tab when the window moves to another workspace", async () => {
    const { result } = await openWorkspaceWith({ tabViews: new Set([BOARD]), pluginsReady: true });
    act(() => result.current.openPluginTab(BOARD));
    await act(async () => {
      await result.current.openFolder("/p/other");
    });
    expect(result.current.workspace?.root).toBe("/p/other");
    expect(viewsOf(result.current.tabs)).not.toContain(BOARD);
  });

  it("closes the tab when its view goes away, and moves to a neighbour", async () => {
    const hook = await openWorkspaceWith({ tabViews: new Set([BOARD]), pluginsReady: true });
    await act(async () => {
      await hook.result.current.openFile("/p/ws/note.md");
    });
    act(() => hook.result.current.openPluginTab(BOARD));
    expect(hook.result.current.activeTab?.kind).toBe("plugin");

    hook.rerender({ tabViews: new Set(), pluginsReady: true });
    expect(viewsOf(hook.result.current.tabs)).toEqual(["(file)"]);
    expect(hook.result.current.activeTab?.kind).toBe("file");
  });

  it("waits for the startup plugin load before closing a tab without a view", async () => {
    const hook = await openWorkspaceWith({ tabViews: new Set(), pluginsReady: false });
    act(() => hook.result.current.openPluginTab(BOARD));
    expect(viewsOf(hook.result.current.tabs)).toEqual([BOARD]);

    // The plugin registered its view by the time the load finished.
    hook.rerender({ tabViews: new Set([BOARD]), pluginsReady: true });
    expect(viewsOf(hook.result.current.tabs)).toEqual([BOARD]);

    hook.rerender({ tabViews: new Set(), pluginsReady: true });
    expect(hook.result.current.tabs).toHaveLength(0);
  });

  it("Back does not reopen a tab whose view is gone", async () => {
    const hook = await openWorkspaceWith({ tabViews: new Set([BOARD]), pluginsReady: true });
    await act(async () => {
      await hook.result.current.openFile("/p/ws/a.md");
    });
    act(() => hook.result.current.openPluginTab(BOARD));
    await act(async () => {
      await hook.result.current.openFile("/p/ws/b.md");
    });
    hook.rerender({ tabViews: new Set(), pluginsReady: true });
    expect(viewsOf(hook.result.current.tabs)).toEqual(["(file)", "(file)"]);

    await act(async () => {
      hook.result.current.navigateBack();
    });
    expect(viewsOf(hook.result.current.tabs)).toEqual(["(file)", "(file)"]);
    expect(hook.result.current.activeFile?.path).toBe("/p/ws/a.md");
  });
});
