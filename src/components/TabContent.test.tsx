import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PluginsContext } from "@/contexts/PluginsContext";
import type { TabsContextValue } from "@/contexts/TabsContext";
import type { FencedBlock } from "@/lib/fencedBlockEdit";
import { registerDocumentView } from "@/lib/plugins/documentViews";
import type { DocumentViewEntry } from "@/lib/plugins/types";
import type { EditorMode } from "@/lib/settings";
import type { FileTab, PluginTab } from "@/lib/tabs";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { TabsWrapper, tabsContextValue } from "@/test/fixtures/tabsContext";
import { TabContent } from "./TabContent";

vi.mock("./editor/lazyEditor", () => ({
  MarkdownEditor: ({ onChange }: { onChange: (s: string) => void }) => (
    <button type="button" data-testid="lazy-editor" onClick={() => onChange("EDITED")}>
      editor
    </button>
  ),
  SplitView: ({
    onChange,
    onOpenWikilink,
  }: {
    onChange: (s: string) => void;
    onOpenWikilink?: (path: string) => void;
  }) => (
    <div data-testid="lazy-split">
      <button type="button" data-testid="split-change" onClick={() => onChange("EDITED")}>
        change
      </button>
      <button
        type="button"
        data-testid="split-wikilink"
        onClick={() => onOpenWikilink?.("/note.md")}
      >
        wikilink
      </button>
    </div>
  ),
}));

vi.mock("./plugins/PluginTabView", () => ({
  PluginTabView: ({ tab }: { tab: PluginTab }) => (
    <div data-testid="plugin-tab-view">{`${tab.view} in ${tab.root}`}</div>
  ),
}));

// The handler the viewer last received, so a test can save a block through it.
const viewer = vi.hoisted(() => ({
  onFencedBlockEdit: undefined as
    | ((block: FencedBlock, code: string) => Promise<boolean>)
    | undefined,
}));

vi.mock("./markdown/MarkdownViewer", () => ({
  MarkdownViewer: ({
    filePath,
    content,
    onFencedBlockEdit,
  }: {
    filePath?: string;
    content: string;
    onFencedBlockEdit?: (block: FencedBlock, code: string) => Promise<boolean>;
  }) => {
    viewer.onFencedBlockEdit = onFencedBlockEdit;
    return (
      <div data-testid="markdown-viewer" data-content={content}>
        {filePath}
      </div>
    );
  },
}));

vi.mock("./markdown/ImageViewer", () => ({
  ImageViewer: ({ filePath }: { filePath?: string }) => (
    <div data-testid="image-viewer">{filePath}</div>
  ),
}));

vi.mock("./canvas/lazyCanvas", () => ({
  CanvasViewer: ({ filePath, content }: { filePath?: string; content: string }) => (
    <div data-testid="canvas-viewer" data-content={content}>
      {filePath}
    </div>
  ),
  CanvasEditor: ({ filePath, onChange }: { filePath?: string; onChange: (s: string) => void }) => (
    <button type="button" data-testid="canvas-editor" onClick={() => onChange("CANVAS")}>
      {filePath}
    </button>
  ),
}));

vi.mock("./DocumentViewPane", () => ({
  DocumentViewPane: ({
    view,
    filePath,
    mode,
  }: {
    view?: DocumentViewEntry;
    filePath: string;
    mode: EditorMode;
  }) => <div data-testid="document-view">{`${filePath} ${mode} ${view?.id ?? "source"}`}</div>,
}));

function makeNotebookTab(mode: EditorMode = "view"): FileTab {
  return {
    id: "tab-nb",
    kind: "file",
    file: {
      path: "/p/analysis.ipynb",
      content: '{"cells": []}',
      scrollTop: 0,
      mode,
      editContent: null,
      dirty: false,
      virtual: false,
      revision: 0,
    },
  };
}

function makeCanvasTab(mode: EditorMode = "view"): FileTab {
  return {
    id: "tab-canvas",
    kind: "file",
    file: {
      path: "/p/board.canvas",
      content: '{"nodes":[],"edges":[]}',
      scrollTop: 0,
      mode,
      editContent: null,
      dirty: false,
      virtual: false,
      revision: 0,
    },
  };
}

function makeFileTab(mode: EditorMode = "view"): FileTab {
  return {
    id: "tab-1",
    kind: "file",
    file: {
      path: "/p/file.md",
      content: "# hi",
      scrollTop: 0,
      mode,
      editContent: null,
      dirty: false,
      virtual: false,
      revision: 0,
    },
  };
}

function makeImageTab(): FileTab {
  return {
    id: "tab-img",
    kind: "file",
    file: {
      path: "/p/diagram.svg",
      // Images carry no text content; the viewer renders from the asset protocol.
      content: null,
      scrollTop: 0,
      mode: "view",
      editContent: null,
      dirty: false,
      virtual: false,
      revision: 0,
    },
  };
}

function makePluginTab(): PluginTab {
  return { id: "tab-g", kind: "plugin", view: "notes/board", root: "/workspace", file: null };
}

function renderTabContent(over: Partial<TabsContextValue>, searchOpen = false) {
  const value = tabsContextValue(over);
  const onSearchClose = vi.fn();
  const result = render(
    <TabsWrapper value={value}>
      <TabContent searchOpen={searchOpen} onSearchClose={onSearchClose} />
    </TabsWrapper>,
  );
  return { ...result, value, onSearchClose };
}

describe("TabContent", () => {
  it("renders nothing when no active tab", () => {
    const { container } = renderTabContent({ activeTab: null });
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing when the active file has no content", () => {
    const tab = makeFileTab("view");
    tab.file.content = null;
    const { container } = renderTabContent({
      activeTab: tab,
      activeTabId: tab.id,
      activeFile: tab.file,
    });
    expect(container.firstChild).toBeNull();
  });

  it("renders the viewer for an empty document (empty string is loaded content, not absence)", () => {
    const tab = makeFileTab("view");
    tab.file.content = "";
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    expect(screen.getByTestId("markdown-viewer")).toBeInTheDocument();
  });

  it("enters edit mode from an empty document", () => {
    const tab = makeFileTab("edit");
    tab.file.content = "";
    tab.file.editContent = "";
    const { getByTestId } = renderTabContent({
      activeTab: tab,
      activeTabId: tab.id,
      activeFile: tab.file,
    });
    expect(getByTestId("lazy-editor")).toBeInTheDocument();
  });

  it("hands a plugin tab to its view", () => {
    const tab = makePluginTab();
    renderTabContent({ tabs: [tab], activeTab: tab, activeTabId: tab.id });
    expect(screen.getByTestId("plugin-tab-view")).toHaveTextContent("notes/board in /workspace");
    expect(screen.queryByTestId("markdown-viewer")).toBeNull();
  });

  it("renders MarkdownViewer in view mode", () => {
    const tab = makeFileTab("view");
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    expect(screen.getByTestId("markdown-viewer")).toHaveTextContent("/p/file.md");
  });

  it("shows unsaved edits in the viewer of a tab left dirty in view mode", () => {
    const tab = makeFileTab("view");
    tab.file.editContent = "# hi\n\nunsaved";
    tab.file.dirty = true;
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    expect(screen.getByTestId("markdown-viewer")).toHaveAttribute(
      "data-content",
      tab.file.editContent,
    );
  });

  it("renders an untitled document's text in the viewer before it has ever been saved", () => {
    // Nothing is on disk yet, so content is still empty: the text lives in the
    // buffer alone.
    const tab = makeFileTab("view");
    tab.file.virtual = true;
    tab.file.content = "";
    tab.file.editContent = "# hello";
    tab.file.dirty = true;
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    expect(screen.getByTestId("markdown-viewer")).toHaveAttribute("data-content", "# hello");
  });

  it("renders MarkdownEditor in edit mode and forwards changes to updateEditContent", () => {
    const tab = makeFileTab("edit");
    const updateEditContent = vi.fn();
    const { getByTestId } = renderTabContent({
      activeTab: tab,
      activeTabId: tab.id,
      activeFile: tab.file,
      updateEditContent,
    });
    expect(getByTestId("lazy-editor")).toBeInTheDocument();
    getByTestId("lazy-editor").click();
    expect(updateEditContent).toHaveBeenCalledWith(tab.id, "EDITED");
  });

  it("renders SplitView in split mode", () => {
    const tab = makeFileTab("split");
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    expect(screen.getByTestId("lazy-split")).toBeInTheDocument();
  });

  it("routes wikilink clicks to a workspace member through openFile", () => {
    const tab = makeFileTab("split");
    const openFile = vi.fn();
    const { getByTestId } = renderTabContent({
      activeTab: tab,
      activeTabId: tab.id,
      activeFile: tab.file,
      workspaceFiles: ["/note.md"],
      openFile,
    });
    getByTestId("split-wikilink").click();
    expect(openFile).toHaveBeenCalledWith("/note.md");
  });

  // The path rides on a data attribute the sanitizer keeps, so raw HTML in a
  // note can name any file the session holds a grant for.
  it("ignores a wikilink to a path outside the workspace listing", () => {
    const tab = makeFileTab("split");
    const openFile = vi.fn();
    const { getByTestId } = renderTabContent({
      activeTab: tab,
      activeTabId: tab.id,
      activeFile: tab.file,
      workspaceFiles: ["/other.md"],
      openFile,
    });
    getByTestId("split-wikilink").click();
    expect(openFile).not.toHaveBeenCalled();
  });

  it.each(["view", "split", "edit"] as const)(
    "shows a notebook read-only in %s mode while no plugin draws it",
    (mode) => {
      const tab = makeNotebookTab(mode);
      renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
      expect(screen.getByTestId("document-view")).toHaveTextContent(
        `/p/analysis.ipynb ${mode} source`,
      );
      // Never the markdown editor: that would expose a write path.
      expect(screen.queryByTestId("lazy-editor")).toBeNull();
      expect(screen.queryByTestId("lazy-split")).toBeNull();
    },
  );

  it("hands a file to the plugin view registered for it, and back once it goes", () => {
    const tab = makeNotebookTab("view");
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });

    let remove = () => {};
    act(() => {
      remove = registerDocumentView({
        pluginId: "p",
        id: "cells",
        extensions: ["ipynb"],
        language: "json",
        title: () => "Cells",
        mount: () => {},
      });
    });
    expect(screen.getByTestId("document-view")).toHaveTextContent("/p/analysis.ipynb view cells");

    act(() => remove());
    expect(screen.getByTestId("document-view")).toHaveTextContent("/p/analysis.ipynb view source");
  });

  it("holds a notebook back while the plugins start, rather than flash its JSON", () => {
    const tab = makeNotebookTab("view");
    const tabs = tabsContextValue({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    const ui = (initialLoadDone: boolean) => (
      <PluginsContext.Provider value={pluginsContextValue({ initialLoadDone })}>
        <TabsWrapper value={tabs}>
          <TabContent searchOpen={false} onSearchClose={() => {}} />
        </TabsWrapper>
      </PluginsContext.Provider>
    );
    const { rerender } = render(ui(false));
    expect(screen.queryByTestId("document-view")).toBeNull();

    // The plugin failed to load: the source is better than nothing.
    rerender(ui(true));
    expect(screen.getByTestId("document-view")).toHaveTextContent("source");
  });

  it("renders the image viewer for an image tab, even with null content", () => {
    const tab = makeImageTab();
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    expect(screen.getByTestId("image-viewer")).toHaveTextContent("/p/diagram.svg");
    // The null-content guard must not pre-empt the image branch.
    expect(screen.queryByTestId("markdown-viewer")).toBeNull();
  });

  it("renders the read-only canvas viewer for a .canvas tab in view mode", () => {
    const tab = makeCanvasTab("view");
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    expect(screen.getByTestId("canvas-viewer")).toHaveTextContent("/p/board.canvas");
    expect(screen.queryByTestId("markdown-viewer")).toBeNull();
  });

  it("shows unsaved edits in the canvas viewer (editContent wins over content)", () => {
    const tab = makeCanvasTab("view");
    tab.file.editContent = '{"nodes":[{"id":"new"}],"edges":[]}';
    tab.file.dirty = true;
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    expect(screen.getByTestId("canvas-viewer")).toHaveAttribute(
      "data-content",
      tab.file.editContent,
    );
  });

  it("renders the canvas editor in edit mode and commits changes via commitEdit", () => {
    const tab = makeCanvasTab("edit");
    const commitEdit = vi.fn();
    const { getByTestId } = renderTabContent({
      activeTab: tab,
      activeTabId: tab.id,
      activeFile: tab.file,
      commitEdit,
    });
    expect(getByTestId("canvas-editor")).toBeInTheDocument();
    // Canvas JSON must never reach the markdown editor.
    expect(screen.queryByTestId("lazy-editor")).toBeNull();
    getByTestId("canvas-editor").click();
    expect(commitEdit).toHaveBeenCalledWith(tab.id, "CANVAS");
  });

  it("saves a plugin block of the viewed document through editFencedBlock", async () => {
    const tab = makeFileTab("view");
    const editFencedBlock = vi.fn().mockResolvedValue(true);
    renderTabContent({
      activeTab: tab,
      activeTabId: tab.id,
      activeFile: tab.file,
      editFencedBlock,
    });
    const block = { startLine: 1, endLine: 3, code: "old" };

    await expect(viewer.onFencedBlockEdit?.(block, "new")).resolves.toBe(true);
    expect(editFencedBlock).toHaveBeenCalledWith(tab.id, "/p/file.md", block, "new");
  });

  it("refuses a plugin block save when no tab id is active", async () => {
    const tab = makeFileTab("view");
    const editFencedBlock = vi.fn();
    renderTabContent({ activeTab: tab, activeTabId: null, activeFile: tab.file, editFencedBlock });

    await expect(
      viewer.onFencedBlockEdit?.({ startLine: 1, endLine: 3, code: "old" }, "new"),
    ).resolves.toBe(false);
    expect(editFencedBlock).not.toHaveBeenCalled();
  });

  it("drops canvas commits when no tab id is active", () => {
    const tab = makeCanvasTab("edit");
    const commitEdit = vi.fn();
    const { getByTestId } = renderTabContent({
      activeTab: tab,
      activeTabId: null,
      activeFile: tab.file,
      commitEdit,
    });
    getByTestId("canvas-editor").click();
    expect(commitEdit).not.toHaveBeenCalled();
  });

  it("drops editor changes when no tab id is active", () => {
    const tab = makeFileTab("edit");
    const updateEditContent = vi.fn();
    const { getByTestId } = renderTabContent({
      activeTab: tab,
      activeTabId: null,
      activeFile: tab.file,
      updateEditContent,
    });
    getByTestId("lazy-editor").click();
    expect(updateEditContent).not.toHaveBeenCalled();
  });

  it("renders the canvas editor in split mode too", () => {
    const tab = makeCanvasTab("split");
    renderTabContent({ activeTab: tab, activeTabId: tab.id, activeFile: tab.file });
    expect(screen.getByTestId("canvas-editor")).toBeInTheDocument();
    expect(screen.queryByTestId("lazy-split")).toBeNull();
  });
});
