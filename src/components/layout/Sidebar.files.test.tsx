import { invoke } from "@tauri-apps/api/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { Sidebar } from "@/components/layout/Sidebar";
import { PluginsContext } from "@/contexts/PluginsContext";
import { SyncConfigProvider } from "@/contexts/SyncConfigProvider";
import { pickMoveDir } from "@/lib/pickers";
import { createRegistry } from "@/lib/plugins/registry";
import type { FileTreeFilter } from "@/lib/plugins/types";
import { expectConsole } from "@/test/consoleGuard";
import { registerBoardView } from "@/test/fixtures/boardView";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import {
  makeFileTab,
  makeWorkspace,
  type RenderOpts,
  renderSidebar,
  Wrapper,
} from "@/test/fixtures/sidebar";
import { searchController } from "@/test/fixtures/workspaceSearch";

vi.mock("@/lib/pickers", () => ({
  pickMoveDir: vi.fn(),
}));

/** A sidebar whose search is open and can be closed. */
function SearchedSidebar() {
  const [open, setOpen] = useState(true);
  const search = searchController({ open, closePanel: () => setOpen(false) });
  return <Sidebar search={search} onOpenPalette={vi.fn()} onOpenSync={null} side="left" />;
}

describe("Sidebar files panel", () => {
  it("shows the search in the tree's place", async () => {
    const open = searchController({ open: true });
    const { container } = renderSidebar({ workspace: makeWorkspace(), search: open });
    await waitFor(() => expect(container.querySelector("search")).toBeInTheDocument());
    expect(container.querySelector("[data-tree-path]")).toBeNull();
    expect(screen.queryByRole("button", { name: "New note" })).not.toBeInTheDocument();
  });

  // Close workspace comes up under the pointer that closed the search.
  it("does not close the workspace on the second half of a double click on Close search", async () => {
    const closeWorkspace = vi.fn();
    const now = vi.spyOn(performance, "now");
    render(
      <Wrapper opts={{ workspace: makeWorkspace(), tabs: { closeWorkspace } }}>
        <SearchedSidebar />
      </Wrapper>,
    );
    const closeSearch = await screen.findByRole("button", { name: "Close search" });
    now.mockReturnValue(1000);
    fireEvent.click(closeSearch);
    now.mockReturnValue(1900);
    fireEvent.click(screen.getByRole("button", { name: "Close workspace" }));
    expect(closeWorkspace).not.toHaveBeenCalled();
    now.mockReturnValue(1901);
    fireEvent.click(screen.getByRole("button", { name: "Close workspace" }));
    now.mockRestore();
    expect(closeWorkspace).toHaveBeenCalledOnce();
  });

  it.each([
    ["the open file", "C:\\notes\\b.md", "C:\\notes\\b.md"],
    ["the first file when the open one is elsewhere", "C:\\elsewhere.md", "C:\\notes\\a.md"],
    ["the first file when none is open", null, "C:\\notes\\a.md"],
  ])("moves the focus from the closed search to %s", async (_, openPath, focused) => {
    const root = "C:\\notes";
    const nodes = ["a.md", "b.md"].map((name) => ({
      name,
      path: `${root}\\${name}`,
      isDirectory: false,
      modified: 0,
    }));
    const tab = makeFileTab();
    const activeTab = openPath ? { ...tab, file: { ...tab.file, path: openPath } } : null;
    const workspace = makeWorkspace({ root, nodes: new Map([[root, nodes]]) });
    render(
      <Wrapper opts={{ workspace, activeTab }}>
        <SearchedSidebar />
      </Wrapper>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Close search" }));
    expect(document.activeElement).toHaveAttribute("data-tree-path", focused);
  });

  it("gives way to a list a plugin sets while the search is open, not to one set before", () => {
    const closePanel = vi.fn();
    const search = searchController({ open: true, closePanel });
    const registry = createRegistry<FileTreeFilter>();
    const filter = (label: string) => ({ label, paths: [], onClear: vi.fn() });
    registry.register(filter("#old"));
    render(
      <PluginsContext.Provider value={pluginsContextValue({ fileTreeFilters: registry })}>
        <Wrapper opts={{ workspace: makeWorkspace() }}>
          <Sidebar search={search} onOpenPalette={vi.fn()} onOpenSync={null} side="left" />
        </Wrapper>
      </PluginsContext.Provider>,
    );
    expect(closePanel).not.toHaveBeenCalled();
    act(() => {
      registry.register(filter("#new"));
    });
    expect(closePanel).toHaveBeenCalledOnce();
  });

  it("file toolbar creates at the root and collapses all when expanded", async () => {
    const createNote = vi.fn();
    const createFolder = vi.fn();
    const collapseAll = vi.fn();
    renderSidebar({
      workspace: makeWorkspace({ expanded: new Set(["/tmp/notes/sub"]) }),
      tabs: { createNote, createFolder, collapseAll },
    });

    fireEvent.click(screen.getByRole("button", { name: "New note" }));
    await waitFor(() => expect(createNote).toHaveBeenCalledWith("/tmp/notes"));
    fireEvent.click(screen.getByRole("button", { name: "New folder" }));
    await waitFor(() => expect(createFolder).toHaveBeenCalledWith("/tmp/notes"));

    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(collapseAll).toHaveBeenCalledOnce();
  });

  it("file toolbar expands all when nothing is expanded", () => {
    const expandAll = vi.fn();
    renderSidebar({ workspace: makeWorkspace(), tabs: { expandAll } });
    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(expandAll).toHaveBeenCalledOnce();
  });

  it("closes the workspace from the files toolbar", () => {
    const closeWorkspace = vi.fn();
    renderSidebar({ workspace: makeWorkspace(), tabs: { closeWorkspace } });
    fireEvent.click(screen.getByRole("button", { name: "Close workspace" }));
    expect(closeWorkspace).toHaveBeenCalledOnce();
  });

  it("file menu duplicates, reveals, and moves an entry", async () => {
    vi.mocked(pickMoveDir).mockResolvedValue("/tmp/notes/sub");
    const duplicatePath = vi.fn();
    const movePath = vi.fn();
    renderSidebar({ workspace: makeWorkspace(), tabs: { duplicatePath, movePath } });

    fireEvent.contextMenu(screen.getByText("readme.md"));
    fireEvent.click(screen.getByText("Make a copy"));
    expect(duplicatePath).toHaveBeenCalledWith("/tmp/notes/readme.md");

    fireEvent.contextMenu(screen.getByText("readme.md"));
    fireEvent.click(screen.getByText("Show in system explorer"));
    expect(invoke).toHaveBeenCalledWith("reveal_path", { path: "/tmp/notes/readme.md" });

    fireEvent.contextMenu(screen.getByText("readme.md"));
    fireEvent.click(screen.getByText("Move to…"));
    await waitFor(() =>
      expect(movePath).toHaveBeenCalledWith("/tmp/notes/readme.md", "/tmp/notes/sub"),
    );
  });

  it("draws a plugin's type with its own icon", () => {
    const icon = '<svg viewBox="0 0 16 16"><circle r="4"/></svg>';
    onTestFinished(registerBoardView({ create: { title: () => "New Board", content: "", icon } }));
    renderSidebar({ workspace: makeWorkspace() });
    fireEvent.contextMenu(screen.getByText("readme.md"));
    const entry = screen.getByRole("menuitem", { name: "New Board" });
    expect(entry.querySelector("[data-plugin-icon]")).not.toBeNull();
  });

  it("offers a plugin's type that has no icon", () => {
    onTestFinished(registerBoardView({ create: { title: () => "New Board", content: "" } }));
    renderSidebar({ workspace: makeWorkspace() });
    fireEvent.contextMenu(screen.getByText("readme.md"));
    const entry = screen.getByRole("menuitem", { name: "New Board" });
    expect(entry.querySelector("[data-plugin-icon], svg")).toBeNull();
  });

  it("creates a document of a plugin's type in the entry's directory from the file menu", async () => {
    onTestFinished(registerBoardView());
    const createFromView = vi.fn(async () => null);
    renderSidebar({ workspace: makeWorkspace(), tabs: { createFromView } });

    fireEvent.contextMenu(screen.getByText("readme.md"));
    fireEvent.click(screen.getByText("New Board"));
    await waitFor(() =>
      expect(createFromView).toHaveBeenCalledWith(
        expect.objectContaining({ id: "board" }),
        "/tmp/notes",
      ),
    );
  });

  it("renames an entry from the file menu", async () => {
    const renamePath = vi.fn();
    renderSidebar({ workspace: makeWorkspace(), tabs: { renamePath } });

    fireEvent.contextMenu(screen.getByText("readme.md"));
    fireEvent.click(screen.getByText("Rename"));
    const input = await screen.findByRole("textbox");
    fireEvent.change(input, { target: { value: "renamed" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(renamePath).toHaveBeenCalledWith("/tmp/notes/readme.md", "renamed", []),
    );
  });

  it("deletes an entry from the file menu", async () => {
    const deletePath = vi.fn();
    renderSidebar({ workspace: makeWorkspace(), tabs: { deletePath } });

    fireEvent.contextMenu(screen.getByText("readme.md"));
    fireEvent.click(screen.getByText("Delete"));
    await waitFor(() => expect(deletePath).toHaveBeenCalledWith("/tmp/notes/readme.md"));
  });

  it("Move to… does nothing when the picker is cancelled", async () => {
    vi.mocked(pickMoveDir).mockResolvedValue(null);
    const movePath = vi.fn();
    renderSidebar({ workspace: makeWorkspace(), tabs: { movePath } });

    fireEvent.contextMenu(screen.getByText("readme.md"));
    fireEvent.click(screen.getByText("Move to…"));
    await waitFor(() => expect(pickMoveDir).toHaveBeenCalled());
    expect(movePath).not.toHaveBeenCalled();
  });

  it("Move to… logs a refused picker and moves nothing", async () => {
    expectConsole(/Failed to pick a move destination/);
    vi.mocked(pickMoveDir).mockRejectedValue("path is outside the allowed workspaces and files");
    const movePath = vi.fn();
    const consoleError = vi.spyOn(console, "error");
    renderSidebar({ workspace: makeWorkspace(), tabs: { movePath } });

    fireEvent.contextMenu(screen.getByText("readme.md"));
    fireEvent.click(screen.getByText("Move to…"));
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to pick a move destination:",
        "path is outside the allowed workspaces and files",
      ),
    );
    expect(movePath).not.toHaveBeenCalled();
  });

  describe("file tree filter", () => {
    const work: FileTreeFilter = {
      label: "#work (2)",
      paths: ["/tmp/notes/readme.md", "/tmp/notes/deep/plan.md"],
      onClear: vi.fn(),
    };

    const plainSidebar = (
      <Sidebar search={searchController()} onOpenPalette={vi.fn()} onOpenSync={null} side="left" />
    );

    function renderFiltered(
      filter: FileTreeFilter,
      opts: RenderOpts = {},
      sidebar: ReactNode = plainSidebar,
    ) {
      const fileTreeFilters = createRegistry<FileTreeFilter>();
      const remove = fileTreeFilters.register(filter);
      const fullOpts = { activeTab: makeFileTab(), workspace: makeWorkspace(), ...opts };
      render(
        <PluginsContext.Provider value={pluginsContextValue({ fileTreeFilters })}>
          <Wrapper opts={fullOpts}>{sidebar}</Wrapper>
        </PluginsContext.Provider>,
      );
      return { fileTreeFilters, remove };
    }

    it.each([
      ["the open file", "/tmp/notes/deep/plan.md", "deep/plan.md"],
      ["the first file when the open one is not in the list", "/tmp/post.md", "readme.md"],
    ])("moves the focus from the closed search to %s", async (_, openPath, focused) => {
      const tab = makeFileTab();
      const activeTab = { ...tab, file: { ...tab.file, path: openPath } };
      renderFiltered(work, { activeTab }, <SearchedSidebar />);
      fireEvent.click(await screen.findByRole("button", { name: "Close search" }));
      const row = screen.getByRole("button", { name: focused });
      expect(row).toHaveFocus();

      // The browser presses a button on every Enter it is not told to ignore.
      expect(fireEvent.keyDown(row, { key: "Enter", repeat: true })).toBe(false);
      expect(fireEvent.keyDown(row, { key: "Enter" })).toBe(true);
    });

    // The filtered list replaces the tree: matches can live in folders the
    // lazily-loaded tree has never expanded.
    it("replaces the tree with the files a plugin filters it to", () => {
      renderFiltered(work);
      expect(screen.getByText("#work (2)")).toBeInTheDocument();
      expect(screen.getByText("deep/plan.md")).toBeInTheDocument();
    });

    it("opens a file from the filtered list", () => {
      const openFile = vi.fn();
      renderFiltered(work, { tabs: { openFile } });
      fireEvent.click(screen.getByText("deep/plan.md"));
      expect(openFile).toHaveBeenCalledWith("/tmp/notes/deep/plan.md");
    });

    it("hands the clear button to the plugin that owns the filter", () => {
      const onClear = vi.fn();
      renderFiltered({ ...work, onClear });
      fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
      expect(onClear).toHaveBeenCalledOnce();
    });

    it("restores the tree when the plugin removes its filter", () => {
      const { remove } = renderFiltered(work);
      act(() => remove());
      expect(screen.getByText("readme.md")).toBeInTheDocument();
      expect(screen.queryByText("#work (2)")).not.toBeInTheDocument();
    });

    it("hides the tree-only toolbar actions while a filter replaces the tree", () => {
      renderFiltered(work);
      expect(screen.queryByRole("button", { name: "New note" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Close workspace" })).toBeInTheDocument();
    });

    it("shows the newest filter when plugins register more than one", () => {
      const { fileTreeFilters } = renderFiltered(work);
      act(() => {
        fileTreeFilters.register({
          label: "#personal (1)",
          paths: ["/tmp/notes/diary.md"],
          onClear: vi.fn(),
        });
      });
      expect(screen.getByText("#personal (1)")).toBeInTheDocument();
      expect(screen.queryByText("#work (2)")).not.toBeInTheDocument();
    });
  });
});

describe("Sidebar files panel layout", () => {
  it("leads with the workspace's name and labels the tree", () => {
    renderSidebar({ workspace: makeWorkspace() });
    expect(screen.getByRole("button", { name: "notes" })).toHaveAttribute("title", "/tmp/notes");
    expect(screen.getByText("notes")).toHaveAttribute("dir", "auto");
    expect(screen.getByRole("heading", { name: "Files" })).toBeInTheDocument();
  });

  it("opens the palette from the search field", () => {
    const onOpenPalette = vi.fn();
    render(
      <Wrapper opts={{ activeTab: makeFileTab(), workspace: makeWorkspace() }}>
        <Sidebar
          search={searchController()}
          onOpenPalette={onOpenPalette}
          onOpenSync={null}
          side="left"
        />
      </Wrapper>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Find a file/ }));
    expect(onOpenPalette).toHaveBeenCalled();
  });

  it.each(["combined", "beside", "split"] as const)(
    "ends the files column with the workspace's sync state in the %s layout",
    async (sidebarLayout) => {
      vi.mocked(invoke).mockResolvedValue(null as never);
      const onOpenSync = vi.fn();
      const opts = { activeTab: makeFileTab(), workspace: makeWorkspace(), sidebarLayout };
      render(
        <Wrapper opts={opts}>
          <SyncConfigProvider>
            <Sidebar
              search={searchController()}
              onOpenPalette={vi.fn()}
              onOpenSync={onOpenSync}
              side="left"
            />
            <Sidebar
              search={searchController()}
              onOpenPalette={vi.fn()}
              onOpenSync={onOpenSync}
              side="right"
            />
          </SyncConfigProvider>
        </Wrapper>,
      );
      const sync = await screen.findAllByRole("button", { name: "Local workspace" });
      expect(sync).toHaveLength(1);
      fireEvent.click(sync[0]);
      expect(onOpenSync).toHaveBeenCalled();
    },
  );

  it("shows no sync state while cloud sync is off", async () => {
    renderSidebar({ workspace: makeWorkspace() });
    await act(async () => {});
    expect(screen.queryByText("Local workspace")).toBeNull();
  });
});
