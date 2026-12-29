import { invoke } from "@tauri-apps/api/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pickFolder, pickNewWorkspace } from "@/lib/pickers";
import { saveWorkspaceSession } from "@/lib/workspaceSession";
import { expectConsole } from "@/test/consoleGuard";
import { defaultOptions, makeInvoker, resetTabsMocks } from "@/test/tabsHarness";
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

describe("useTabs workspace interactions", () => {
  it("openFolder with no path prompts a dialog and routes the choice via the window manager", async () => {
    vi.mocked(pickFolder).mockResolvedValue("/p/picked");
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFolder();
    });

    expect(pickFolder).toHaveBeenCalled();
    // The pick is handed to Rust routing (which may focus, adopt, or spawn a
    // window); the frontend does not adopt it directly here.
    expect(invoke).toHaveBeenCalledWith("request_open", { path: "/p/picked" });
  });

  it("createWorkspace creates a folder and routes it via the window manager", async () => {
    vi.mocked(pickNewWorkspace).mockResolvedValue("/p/new-ws");
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.createWorkspace();
    });

    expect(pickNewWorkspace).toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith("request_open", { path: "/p/new-ws" });
  });

  it("openWorkspace routes a recent folder via the window manager, adopting nothing itself", async () => {
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openWorkspace("/p/recent");
    });

    expect(invoke).toHaveBeenCalledWith("request_open", { path: "/p/recent" });
    expect(result.current.workspace).toBeNull();
  });

  // Rust refuses a request_open for a folder it holds no grant for or that is
  // gone; every caller surfaces it.
  function refuseRequestOpen() {
    expectConsole(/Failed to open the folder/);
    const routing = makeInvoker() as typeof invoke;
    vi.mocked(invoke).mockImplementation(((cmd: string, args?: unknown) =>
      cmd === "request_open"
        ? Promise.reject("path is outside the allowed workspaces")
        : routing(cmd, args as never)) as typeof invoke);
  }

  it("openFolder surfaces a refused routing request as a workspace notice", async () => {
    vi.mocked(pickFolder).mockResolvedValue("/p/picked");
    refuseRequestOpen();
    const onWorkspaceNotice = vi.fn();
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFolder();
    });

    expect(onWorkspaceNotice).toHaveBeenCalledWith({
      key: "error.couldntOpenFile",
      values: { name: "picked" },
    });
  });

  it("openWorkspace says when a recent folder is gone, and leaves the list alone", async () => {
    refuseRequestOpen();
    const onWorkspaceNotice = vi.fn();
    const onSettingsChange = vi.fn();
    const { result } = renderHook(() =>
      useTabs(
        defaultOptions({
          onWorkspaceNotice,
          onSettingsChange,
          recentWorkspaces: ["/p/gone", "/p/kept"],
        }),
      ),
    );
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openWorkspace("/p/gone");
    });

    expect(onWorkspaceNotice).toHaveBeenCalledWith({
      key: "error.couldntOpenFile",
      values: { name: "gone" },
    });
    expect(onSettingsChange).not.toHaveBeenCalledWith(
      "behavior.recentWorkspaces",
      expect.anything(),
    );
  });

  it("createWorkspace surfaces a refused routing request as a workspace notice", async () => {
    vi.mocked(pickNewWorkspace).mockResolvedValue("/p/new-ws");
    refuseRequestOpen();
    const onWorkspaceNotice = vi.fn();
    const { result } = renderHook(() => useTabs(defaultOptions({ onWorkspaceNotice })));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.createWorkspace();
    });

    expect(onWorkspaceNotice).toHaveBeenCalledWith({
      key: "error.couldntOpenFile",
      values: { name: "new-ws" },
    });
  });

  it("createWorkspace bails when the dialog is cancelled", async () => {
    vi.mocked(pickNewWorkspace).mockResolvedValue(null);
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.createWorkspace();
    });

    expect(invoke).not.toHaveBeenCalledWith("request_open", expect.anything());
  });

  it("openFolder bails when the directory dialog is cancelled", async () => {
    vi.mocked(pickFolder).mockResolvedValue(null);
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFolder();
    });

    expect(result.current.workspace).toBeNull();
  });

  it("openFolder restores the snapshot's expanded directories and pre-loads their listings", async () => {
    const readDirs: string[] = [];
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_directory: async (_cmd, args) => {
          readDirs.push(String(args?.path ?? ""));
          return [];
        },
      }) as typeof invoke,
    );
    saveWorkspaceSession("/p/ws", {
      tabs: [],
      activeTabPath: "",
      expanded: ["/p/ws/sub"],
      scroll: {},
      zoom: {},
      savedAt: 1,
    });
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.openFolder("/p/ws");
    });

    expect(readDirs).toContain("/p/ws/sub");
    expect(result.current.workspace?.expanded.has("/p/ws/sub")).toBe(true);
    expect(result.current.workspace?.nodes.has("/p/ws/sub")).toBe(true);
  });

  it("toggleExpand is a no-op when no workspace is open", async () => {
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));

    await act(async () => {
      await result.current.toggleExpand("/p/ws/sub");
    });

    expect(result.current.workspace).toBeNull();
  });

  it("toggleExpand collapses an expanded directory and reuses cached listings", async () => {
    let subReads = 0;
    vi.mocked(invoke).mockImplementation(
      makeInvoker({
        read_directory: async (_cmd, args) => {
          if (String(args?.path ?? "") === "/p/ws/sub") subReads += 1;
          return [];
        },
      }) as typeof invoke,
    );
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("/p/ws");
    });

    await act(async () => {
      await result.current.toggleExpand("/p/ws/sub");
    });
    expect(result.current.workspace?.expanded.has("/p/ws/sub")).toBe(true);
    expect(subReads).toBe(1);

    await act(async () => {
      await result.current.toggleExpand("/p/ws/sub");
    });
    expect(result.current.workspace?.expanded.has("/p/ws/sub")).toBe(false);

    // Re-expanding hits the cached listing instead of re-reading the directory.
    await act(async () => {
      await result.current.toggleExpand("/p/ws/sub");
    });
    expect(result.current.workspace?.expanded.has("/p/ws/sub")).toBe(true);
    expect(subReads).toBe(1);
  });

  it("setActiveTab leaving a plugin tab keeps it unchanged", async () => {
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
      await result.current.openFile("/p/a.md");
    });
    const fileId = result.current.tabs.find((t) => t.kind === "file")?.id as string;

    act(() => {
      result.current.setActiveTab(pluginTabId);
    });
    // Leaving the plugin tab: it has no file to stamp a scroll position on.
    act(() => {
      result.current.setActiveTab(fileId);
    });

    const pluginTab = result.current.tabs.find((t) => t.id === pluginTabId);
    expect(pluginTab?.kind === "plugin" ? pluginTab.file : "set").toBeNull();
    expect(result.current.activeTabId).toBe(fileId);
  });

  it("setTabMode on a plugin tab is a no-op", async () => {
    const { result } = renderHook(() => useTabs(defaultOptions()));
    await waitFor(() => expect(result.current.initializing).toBe(false));
    await act(async () => {
      await result.current.openFolder("/p/ws");
    });
    act(() => {
      result.current.openPluginTab("notes/board");
    });
    const pluginTabId = result.current.tabs.find((t) => t.kind === "plugin")?.id as string;

    act(() => {
      result.current.setTabMode(pluginTabId, "edit");
    });

    const pluginTab = result.current.tabs.find((t) => t.id === pluginTabId);
    expect(pluginTab?.kind === "plugin" ? pluginTab.file : "set").toBeNull();
  });
});
