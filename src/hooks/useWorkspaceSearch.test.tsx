import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SidebarLayoutContext,
  type SidebarLayoutContextValue,
} from "@/contexts/SidebarLayoutContext";
import { TabsContext } from "@/contexts/TabsContext";
import { useWorkspaceSearch } from "@/hooks/useWorkspaceSearch";
import { coverApp } from "@/lib/appCover";
import { deferred } from "@/test/deferred";
import { makeWorkspace } from "@/test/fixtures/sidebar";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { tabsContextValue } from "@/test/fixtures/tabsContext";
import { TWO_HITS } from "@/test/fixtures/workspaceSearch";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const locateWhenRendered = vi.hoisted(() =>
  vi.fn((_locate: () => boolean, _onFail?: () => void) => vi.fn()),
);
const locateLineInDocument = vi.hoisted(() => vi.fn());
vi.mock("@/lib/documentHighlight", () => ({ locateWhenRendered, locateLineInDocument }));

function results(total: number) {
  return { files: [], total, truncated: false, oversized: 0 };
}

function renderSearch(
  root: string | null = "/ws",
  layout: Partial<SidebarLayoutContextValue> = {},
  openFile = vi.fn(async (): Promise<string | undefined> => "tab-1"),
) {
  const sidebar = sidebarLayoutValue(layout);
  const showWorkspaceNotice = vi.fn();
  let currentRoot = root;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TabsContext.Provider
      value={tabsContextValue({
        workspace: currentRoot ? makeWorkspace({ root: currentRoot }) : null,
        openFile,
        showWorkspaceNotice,
      })}
    >
      <SidebarLayoutContext.Provider value={sidebar}>{children}</SidebarLayoutContext.Provider>
    </TabsContext.Provider>
  );
  const hook = renderHook(() => useWorkspaceSearch(), { wrapper });
  const changeRoot = (next: string | null) => {
    currentRoot = next;
    hook.rerender();
  };
  return { ...hook, sidebar, openFile, showWorkspaceNotice, changeRoot };
}

beforeEach(() => {
  invoke.mockReset();
  locateWhenRendered.mockClear();
  invoke.mockResolvedValue(results(0));
});

describe("useWorkspaceSearch", () => {
  it("does not scan while the panel is closed", async () => {
    const { result } = renderSearch();
    act(() => result.current.setQuery("needle"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(invoke).not.toHaveBeenCalled();
  });

  it("scans the workspace root with the current query and options", async () => {
    invoke.mockResolvedValue(results(3));
    const { result } = renderSearch();
    act(() => result.current.openPanel());
    act(() => result.current.setQuery("needle"));

    await waitFor(() => expect(result.current.results.total).toBe(3));
    expect(invoke).toHaveBeenLastCalledWith("search_workspace", {
      path: "/ws",
      query: "needle",
      options: { caseSensitive: false, wholeWord: false, regex: false },
    });
  });

  it("re-runs the scan when a toggle flips", async () => {
    const { result } = renderSearch();
    act(() => result.current.openPanel());
    act(() => result.current.setQuery("needle"));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    act(() => result.current.toggleOption("regex"));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    expect(invoke).toHaveBeenLastCalledWith("search_workspace", {
      path: "/ws",
      query: "needle",
      options: { caseSensitive: false, wholeWord: false, regex: true },
    });
  });

  it("clears results when the query is emptied, without a round-trip", async () => {
    invoke.mockResolvedValue(results(2));
    const { result } = renderSearch();
    act(() => result.current.openPanel());
    act(() => result.current.setQuery("needle"));
    await waitFor(() => expect(result.current.results.total).toBe(2));

    act(() => result.current.setQuery(""));
    await waitFor(() => expect(result.current.results.total).toBe(0));
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("refuses to open without a workspace, like the menu item", () => {
    const { result } = renderSearch(null);
    act(() => result.current.openPanel());
    expect(result.current.open).toBe(false);
  });

  it("refuses to open under a dialog, which would cover it", () => {
    const { result } = renderSearch();
    const uncover = coverApp("above");
    act(() => result.current.openPanel());
    expect(result.current.open).toBe(false);
    uncover();
    act(() => result.current.openPanel());
    expect(result.current.open).toBe(true);
  });

  it("takes the caret out of the editor, where typing would go until the field is there", () => {
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    editor.textContent = "text";
    document.body.append(editor);
    getSelection()?.collapse(editor.firstChild, 2);
    const { result } = renderSearch();
    act(() => result.current.openPanel());
    expect(getSelection()?.rangeCount).toBe(0);
    editor.remove();
  });

  it("never scans without a workspace", async () => {
    const { result } = renderSearch(null);
    act(() => result.current.openPanel());
    act(() => result.current.setQuery("needle"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(invoke).not.toHaveBeenCalled();
  });

  it("reports a rejected pattern as a failure and drops stale results", async () => {
    invoke.mockResolvedValue(results(2));
    const { result } = renderSearch();
    act(() => result.current.openPanel());
    act(() => result.current.setQuery("needle"));
    await waitFor(() => expect(result.current.results.total).toBe(2));

    invoke.mockRejectedValue("Invalid search pattern: unclosed group");
    act(() => result.current.setQuery("a("));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.results.total).toBe(0);
    expect(result.current.searching).toBe(false);
  });

  it("ignores a slow scan that rejects after a newer query started", async () => {
    let rejectFirst: (reason: unknown) => void = () => {};
    invoke.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirst = reject;
        }),
    );
    invoke.mockResolvedValue(results(9));

    const { result } = renderSearch();
    act(() => result.current.openPanel());
    act(() => result.current.setQuery("slow"));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    act(() => result.current.setQuery("fast"));
    await waitFor(() => expect(result.current.results.total).toBe(9));

    await act(async () => {
      rejectFirst("Invalid search pattern: stale");
    });
    expect(result.current.failed).toBe(false);
    expect(result.current.results.total).toBe(9);
  });

  it("ignores a slow scan that resolves after a newer query started", async () => {
    let resolveFirst: (value: unknown) => void = () => {};
    invoke.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );
    invoke.mockResolvedValue(results(9));

    const { result } = renderSearch();
    act(() => result.current.openPanel());
    act(() => result.current.setQuery("slow"));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    act(() => result.current.setQuery("fast"));
    await waitFor(() => expect(result.current.results.total).toBe(9));

    await act(async () => {
      resolveFirst(results(1));
    });
    expect(result.current.results.total).toBe(9);
  });

  it("shows the files sidebar first when it is hidden, and leaves a shown one alone", () => {
    const hidden = renderSearch("/ws", { filesVisible: false });
    act(() => hidden.result.current.openPanel());
    expect(hidden.sidebar.toggleFiles).toHaveBeenCalledOnce();
    expect(hidden.result.current.open).toBe(true);

    const shown = renderSearch();
    act(() => shown.result.current.openPanel());
    expect(shown.sidebar.toggleFiles).not.toHaveBeenCalled();
  });

  it("asks for the focus on every open, until the field has taken it", () => {
    const { result } = renderSearch();
    act(() => result.current.openPanel());
    expect(result.current.focusWanted).toBe(true);
    act(() => result.current.onFocused());
    expect(result.current.focusWanted).toBe(false);
    act(() => result.current.openPanel());
    expect(result.current.focusWanted).toBe(true);
  });

  it("closes with the folder it searched, and keeps none of its hits", async () => {
    invoke.mockResolvedValue(TWO_HITS);
    const { result, changeRoot } = renderSearch();
    act(() => result.current.openPanel());
    act(() => result.current.setQuery("needle"));
    await waitFor(() => expect(result.current.results.total).toBe(2));

    changeRoot("/other");
    expect(result.current.open).toBe(false);
    expect(result.current.results.files).toEqual([]);
  });

  it("stays closed when the folder it was left open in comes back", () => {
    const { result, changeRoot } = renderSearch();
    act(() => result.current.openPanel());
    changeRoot("/other");
    changeRoot("/ws");
    expect(result.current.open).toBe(false);
  });

  it("drops a scan still running when the folder changes", async () => {
    const scan = deferred<unknown>();
    invoke.mockReturnValueOnce(scan.promise);
    const { result, changeRoot } = renderSearch();
    act(() => result.current.openPanel());
    act(() => result.current.setQuery("needle"));
    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());

    changeRoot("/other");
    await act(async () => scan.resolve(TWO_HITS));
    expect(result.current.results.files).toEqual([]);
  });

  it("looks for no line in a file that did not open here", async () => {
    const cancel = vi.fn();
    locateWhenRendered.mockReturnValueOnce(cancel);
    const { result } = renderSearch(
      "/ws",
      {},
      vi.fn(async () => undefined),
    );
    const [file] = TWO_HITS.files;
    await act(async () => result.current.openMatch(file.path, file.matches[0]));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("takes the focus out of the tree first, so a name being typed there is saved", () => {
    const field = document.createElement("input");
    const onBlur = vi.fn();
    field.addEventListener("blur", onBlur);
    document.body.append(field);
    field.focus();
    const { result } = renderSearch();
    act(() => result.current.openPanel());
    expect(onBlur).toHaveBeenCalledOnce();
    field.remove();
  });

  it("opens a hit's file at its line, and says when the jump did not land", () => {
    const { result, openFile, showWorkspaceNotice } = renderSearch();
    const [file] = TWO_HITS.files;
    act(() => result.current.openMatch(file.path, file.matches[1]));

    expect(openFile).toHaveBeenCalledWith("/ws/notes/daily.md");
    const [locate, onFail] = locateWhenRendered.mock.calls[0];
    locate();
    expect(locateLineInDocument).toHaveBeenCalledWith(9, "needle");
    expect(showWorkspaceNotice).not.toHaveBeenCalled();
    onFail?.();
    expect(showWorkspaceNotice).toHaveBeenCalledExactlyOnceWith({ key: "error.couldntShowMatch" });
  });

  it("drops a pending jump for a newer one, and keeps it when the search closes", () => {
    const cancel = vi.fn();
    locateWhenRendered.mockReturnValueOnce(cancel);
    const { result } = renderSearch();
    const [file] = TWO_HITS.files;
    act(() => result.current.openPanel());
    act(() => result.current.openMatch(file.path, file.matches[0]));
    act(() => result.current.closePanel());
    expect(cancel).not.toHaveBeenCalled();
    act(() => result.current.openMatch(file.path, file.matches[1]));
    expect(cancel).toHaveBeenCalledOnce();
  });
});
