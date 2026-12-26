import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppMenuContext } from "@/contexts/AppMenuContext";
import { PluginsContext } from "@/contexts/PluginsContext";
import {
  SidebarLayoutContext,
  type SidebarLayoutContextValue,
} from "@/contexts/SidebarLayoutContext";
import { TabsContext, type TabsContextValue } from "@/contexts/TabsContext";
import { createRegistry } from "@/lib/plugins/registry";
import type { CommandEntry, TabViewEntry } from "@/lib/plugins/types";
import { activeFileOf, type FileTab, type PluginTab, type Tab } from "@/lib/tabs";
import { appMenuValue } from "@/test/fixtures/appMenu";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { makeWorkspace } from "@/test/fixtures/sidebar";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { tabsContextValue } from "@/test/fixtures/tabsContext";
import { TabBar } from "./TabBar";

const makeFileTab = (i: number): FileTab => ({
  id: `tab-${i}`,
  kind: "file",
  file: {
    path: `/path/to/file${i}.md`,
    content: `# File ${i}`,
    scrollTop: 0,
    mode: "view",
    editContent: null,
    dirty: false,
    virtual: false,
    revision: 0,
  },
});

const makePluginTab = (i: number): PluginTab => ({
  id: `tab-${i}`,
  kind: "plugin",
  view: "notes/board",
  root: "/Users/me/notes",
  file: null,
});

const ICON = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>';

const boardView = (overrides: Partial<TabViewEntry> = {}): TabViewEntry => ({
  pluginId: "notes",
  id: "board",
  title: () => "Board: notes",
  icon: ICON,
  mount: () => {},
  ...overrides,
});

// A second tab, for a case about one tab's place in the strip: the strip only
// shows once there are two.
const SIBLING = makeFileTab(9);

const makeTabs = (count: number): Tab[] => Array.from({ length: count }, (_, i) => makeFileTab(i));

interface RenderOpts {
  tabs?: Tab[];
  activeTabId?: string | null;
  workspace?: TabsContextValue["workspace"];
  setActiveTab?: (id: string) => void;
  closeTab?: (id: string) => Promise<boolean>;
  closeTabs?: (ids: string[]) => Promise<boolean>;
  setTabMode?: TabsContextValue["setTabMode"];
  moveTab?: (id: string, toIndex: number) => void;
  tocEntries?: TabsContextValue["tocEntries"];
  openFileDialog?: TabsContextValue["openFileDialog"];
  sidebar?: Partial<SidebarLayoutContextValue>;
  tabViews?: TabViewEntry[];
  commands?: CommandEntry[];
  /** Whether Glyph draws the title bar, as it does on Windows and Linux. */
  hasTitleBar?: boolean;
}

function buildContext(opts: RenderOpts): TabsContextValue {
  const tabs = opts.tabs ?? [];
  const activeTabId = opts.activeTabId ?? null;
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  return tabsContextValue({
    tabs,
    activeTab,
    activeTabId,
    activeFile: activeFileOf(activeTab),
    workspace: opts.workspace ?? null,
    closeTab: opts.closeTab ?? vi.fn(),
    closeTabs: opts.closeTabs ?? vi.fn(),
    setActiveTab: opts.setActiveTab ?? vi.fn(),
    setTabMode: opts.setTabMode ?? vi.fn(),
    moveTab: opts.moveTab ?? vi.fn(),
    tocEntries: opts.tocEntries ?? [],
    openFileDialog: opts.openFileDialog ?? vi.fn(),
  });
}

function Wrapper({
  value,
  sidebar,
  plugins,
  children,
}: {
  value: TabsContextValue;
  sidebar: SidebarLayoutContextValue;
  plugins: ReturnType<typeof pluginsContextValue>;
  children: ReactNode;
}) {
  return (
    <PluginsContext.Provider value={plugins}>
      <TabsContext.Provider value={value}>
        <SidebarLayoutContext.Provider value={sidebar}>{children}</SidebarLayoutContext.Provider>
      </TabsContext.Provider>
    </PluginsContext.Provider>
  );
}

function renderTabBar(opts: RenderOpts = {}, onToggleAIChat: (() => void) | null = null) {
  const value = buildContext(opts);
  const sidebar = sidebarLayoutValue(opts.sidebar);
  const tabViews = createRegistry<TabViewEntry>();
  for (const view of opts.tabViews ?? []) tabViews.register(view);
  const commands = createRegistry<CommandEntry>();
  for (const command of opts.commands ?? []) commands.register(command);
  const plugins = pluginsContextValue({ tabViews, commands });
  return {
    ...render(
      <AppMenuContext.Provider value={opts.hasTitleBar ? appMenuValue() : null}>
        <Wrapper value={value} sidebar={sidebar} plugins={plugins}>
          <TabBar onToggleAIChat={onToggleAIChat} onOpenPalette={vi.fn()} />
        </Wrapper>
      </AppMenuContext.Provider>,
    ),
    value,
    sidebar,
    plugins,
    tabViews,
  };
}

describe("TabBar as the title bar", () => {
  const workspace = makeWorkspace();
  const mark = () => screen.queryByRole("button", { name: "Glyph menu" });

  it("puts the header, which the window buttons share, over the row of tabs", () => {
    const { container } = renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0" });
    const rows = [...(container.querySelector(".tab-bar")?.children ?? [])].map(
      (row) => row.className,
    );
    expect(rows).toEqual(["tab-bar-container", "tab-strip"]);
  });

  it.each([
    ["with a document open", makeTabs(1)],
    ["with nothing open", []],
  ])("carries the app menu while the files sidebar is hidden, %s", (_, tabs) => {
    const { container } = renderTabBar({
      tabs,
      activeTabId: tabs[0]?.id,
      workspace,
      sidebar: { filesVisible: false },
      hasTitleBar: true,
    });
    expect(mark()).toBeInTheDocument();
    expect(container.querySelector(".tab-bar-container")).toHaveAttribute(
      "data-tauri-drag-region",
      "deep",
    );
  });

  it("leaves the app menu to the files sidebar while that shows", () => {
    renderTabBar({
      tabs: makeTabs(1),
      activeTabId: "tab-0",
      workspace,
      sidebar: { filesVisible: true },
      hasTitleBar: true,
    });
    expect(mark()).toBeNull();
  });

  it("carries the app menu when no folder is open, as there is no files sidebar", () => {
    renderTabBar({
      tabs: makeTabs(1),
      activeTabId: "tab-0",
      sidebar: { filesVisible: true },
      hasTitleBar: true,
    });
    expect(mark()).toBeInTheDocument();
  });

  it("has neither where the system draws the title bar", () => {
    const { container } = renderTabBar({ tabs: makeTabs(1), activeTabId: "tab-0" });
    expect(mark()).toBeNull();
    expect(container.querySelector("[data-tauri-drag-region]")).toBeNull();
  });
});

describe("TabBar", () => {
  it("keeps the action buttons but shows no tabs when nothing is open", () => {
    const openBoard: CommandEntry = {
      pluginId: "notes",
      id: "open",
      title: "Open Board",
      run: () => {},
      icon: ICON,
      actionBar: true,
    };
    const { container } = renderTabBar({
      tabs: [],
      workspace: { root: "/vault", expanded: new Set(), nodes: new Map() },
      commands: [openBoard],
    });
    expect(container.querySelectorAll(".tab-item")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Command palette" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open Board" })).toBeTruthy();
  });

  it("shows the AI chat toggle only when a callback is provided", () => {
    const onToggleAIChat = vi.fn();
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0" }, onToggleAIChat);
    fireEvent.click(screen.getByRole("button", { name: "AI Chat" }));
    expect(onToggleAIChat).toHaveBeenCalled();
  });

  it("hides the AI chat toggle when no provider is configured (null callback)", () => {
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0" }, null);
    expect(screen.queryByRole("button", { name: "AI Chat" })).not.toBeInTheDocument();
  });

  it("renders tab items with file names", () => {
    renderTabBar({ tabs: makeTabs(3), activeTabId: "tab-0" });
    expect(screen.getByRole("button", { name: "file0.md" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "file1.md" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "file2.md" })).toBeInTheDocument();
  });

  it("relabels a tab when its file is renamed under it", () => {
    const tab = makeFileTab(0);
    const { rerender, value, plugins } = renderTabBar({
      tabs: [tab, SIBLING],
      activeTabId: "tab-0",
    });
    expect(screen.getByRole("button", { name: "file0.md" })).toBeInTheDocument();

    const renamed: FileTab = { ...tab, file: { ...tab.file, path: "/path/to/trip.md" } };
    rerender(
      <Wrapper
        value={{ ...value, tabs: [renamed, SIBLING] }}
        sidebar={sidebarLayoutValue()}
        plugins={plugins}
      >
        <TabBar onToggleAIChat={null} onOpenPalette={vi.fn()} />
      </Wrapper>,
    );
    expect(screen.getByRole("button", { name: "trip.md" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "file0.md" })).not.toBeInTheDocument();
  });

  it("highlights the active tab", () => {
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-1" });
    const activeTab = screen.getByRole("button", { name: "file1.md" }).closest(".tab-item");
    expect(activeTab?.getAttribute("data-active")).toBe("true");
  });

  it("calls setActiveTab when clicking a tab", () => {
    const setActiveTab = vi.fn();
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0", setActiveTab });
    fireEvent.click(screen.getByRole("button", { name: "file1.md" }));
    expect(setActiveTab).toHaveBeenCalledWith("tab-1");
  });

  it("calls closeTab when clicking close button", () => {
    const closeTab = vi.fn();
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0", closeTab });
    fireEvent.click(screen.getByRole("button", { name: "Close file0.md" }));
    expect(closeTab).toHaveBeenCalledWith("tab-0");
  });

  it("calls closeTab on middle-click", () => {
    const closeTab = vi.fn();
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0", closeTab });
    const tabEl = screen.getByRole("button", { name: "file0.md" }).closest(".tab-item")!;
    fireEvent(tabEl, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(closeTab).toHaveBeenCalledWith("tab-0");
  });

  it("ignores aux clicks from buttons other than middle", () => {
    const closeTab = vi.fn();
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0", closeTab });
    const tabEl = screen.getByRole("button", { name: "file0.md" }).closest(".tab-item")!;
    fireEvent(tabEl, new MouseEvent("auxclick", { bubbles: true, button: 2 }));
    expect(closeTab).not.toHaveBeenCalled();
  });

  it("marks file tabs outside the workspace as loose", () => {
    const inside = makeFileTab(0); // /path/to/file0.md
    const base = makeFileTab(1);
    const outside: FileTab = { ...base, file: { ...base.file, path: "/elsewhere/loose.md" } };
    renderTabBar({
      tabs: [inside, outside],
      activeTabId: "tab-0",
      workspace: { root: "/path/to", expanded: new Set(), nodes: new Map() },
    });
    const insideEl = screen.getByRole("button", { name: "file0.md" }).closest(".tab-item");
    const outsideEl = screen.getByRole("button", { name: "loose.md" }).closest(".tab-item");
    expect(insideEl?.hasAttribute("data-loose")).toBe(false);
    expect(outsideEl?.getAttribute("data-loose")).toBe("true");
  });

  it("does not mark file tabs as loose when no workspace is open", () => {
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0", workspace: null });
    expect(
      screen
        .getByRole("button", { name: "file0.md" })
        .closest(".tab-item")
        ?.hasAttribute("data-loose"),
    ).toBe(false);
  });

  it("shows a dirty dot for tabs with unsaved edits", () => {
    const tab = makeFileTab(0);
    const dirtyTab: FileTab = { ...tab, file: { ...tab.file, dirty: true } };
    const { container } = renderTabBar({ tabs: [dirtyTab], activeTabId: "tab-0" });
    expect(container.querySelector(".tab-dirty-dot")).toBeInTheDocument();
  });

  it("shows the dirty dot in the strip for a tab that is not the active one", () => {
    const tab = makeFileTab(0);
    const dirtyTab: FileTab = { ...tab, file: { ...tab.file, dirty: true } };
    const { container } = renderTabBar({ tabs: [dirtyTab, makeFileTab(1)], activeTabId: "tab-1" });
    const dots = container.querySelectorAll(".tab-dirty-dot");
    expect(dots).toHaveLength(1);
    expect(dots[0].closest(".tab-item")).toHaveAttribute("data-tab-index", "0");
  });

  it.each([
    ["a Windows path", "C:\\Users\\me\\notes\\Trip.md", "Trip.md"],
    ["a name with a colon", "/ws/Standup 10:30.md", "Standup 10:30.md"],
    ["a mobile picker URI", "file:///On%20My%20iPhone/Picked%20Note.md", "Picked Note.md"],
  ])("labels a tab on %s with the file's name", (_case, path, name) => {
    const tab = makeFileTab(0);
    renderTabBar({
      tabs: [{ ...tab, file: { ...tab.file, path } }, SIBLING],
      activeTabId: "tab-0",
    });
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });

  it("falls back to Untitled when a file tab has no usable path", () => {
    const tab = makeFileTab(0);
    const bare: FileTab = { ...tab, file: { ...tab.file, path: "" } };
    renderTabBar({ tabs: [bare], activeTabId: "tab-0" });
    expect(screen.getByText("Untitled")).toBeInTheDocument();
  });

  it("labels a plugin tab Untitled while its view is not registered", () => {
    renderTabBar({ tabs: [makePluginTab(0), SIBLING], activeTabId: "tab-0" });
    expect(screen.getByRole("button", { name: "Untitled" })).toBeInTheDocument();
    expect(document.querySelector("[data-plugin-icon]")).toBeNull();
  });

  it("labels a plugin tab by its view id when the view's title throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const view = boardView({
      title: () => {
        throw new Error("no strings yet");
      },
    });
    renderTabBar({ tabs: [makePluginTab(0), SIBLING], activeTabId: "tab-0", tabViews: [view] });
    expect(screen.getByRole("button", { name: "board" })).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("hides the mode toggle when no tab id is active", () => {
    renderTabBar({ tabs: makeTabs(2), activeTabId: null });
    expect(screen.getByRole("button", { name: "file0.md" })).toBeInTheDocument();
    expect(screen.queryByLabelText("View mode")).not.toBeInTheDocument();
  });

  it("renders a plugin tab with its view's title, icon, and kind marker", () => {
    renderTabBar({
      tabs: [makePluginTab(0), SIBLING],
      activeTabId: "tab-0",
      tabViews: [boardView()],
    });
    const activate = screen.getByRole("button", { name: "Board: notes" });
    const tabEl = activate.closest(".tab-item");
    expect(tabEl?.getAttribute("data-tab-kind")).toBe("plugin");
    expect(tabEl?.getAttribute("title")).toBe("/Users/me/notes");
    expect(activate.querySelector("[data-plugin-icon]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Close Board: notes" })).toBeInTheDocument();
  });

  it("shows a plugin tab without an icon when its view has none", () => {
    renderTabBar({
      tabs: [makePluginTab(0), SIBLING],
      activeTabId: "tab-0",
      tabViews: [boardView({ icon: undefined })],
    });
    const activate = screen.getByRole("button", { name: "Board: notes" });
    expect(activate.querySelector("[data-plugin-icon]")).toBeNull();
  });

  it("shows no icon on a file tab", () => {
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0", tabViews: [boardView()] });
    expect(document.querySelector("[data-plugin-icon]")).toBeNull();
  });

  it("names a plugin tab once its view registers", () => {
    const { tabViews } = renderTabBar({ tabs: [makePluginTab(0), SIBLING], activeTabId: "tab-0" });
    expect(screen.queryByRole("button", { name: "Board: notes" })).toBeNull();
    act(() => {
      tabViews.register(boardView());
    });
    expect(screen.getByRole("button", { name: "Board: notes" })).toBeInTheDocument();
  });

  it("hides the mode toggle when a plugin tab is active", () => {
    renderTabBar({
      tabs: [makePluginTab(0), SIBLING],
      activeTabId: "tab-0",
      tabViews: [boardView()],
    });
    expect(screen.queryByLabelText("View mode")).not.toBeInTheDocument();
  });

  it("calls setTabMode with the chosen mode from each toggle button", () => {
    const setTabMode = vi.fn();
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0", setTabMode });

    fireEvent.click(screen.getByRole("button", { name: "View mode" }));
    expect(setTabMode).toHaveBeenCalledWith("tab-0", "view");

    fireEvent.click(screen.getByRole("button", { name: "Edit mode" }));
    expect(setTabMode).toHaveBeenCalledWith("tab-0", "edit");

    fireEvent.click(screen.getByRole("button", { name: "Split mode" }));
    expect(setTabMode).toHaveBeenCalledWith("tab-0", "split");
  });

  it("hides the Split button for canvas files (the board is the editor)", () => {
    const tab = makeFileTab(0);
    const canvasTab: FileTab = {
      ...tab,
      file: { ...tab.file, path: "/path/to/board.canvas" },
    };
    renderTabBar({ tabs: [canvasTab], activeTabId: "tab-0" });
    expect(screen.getByLabelText("View mode")).toBeInTheDocument();
    expect(screen.getByLabelText("Edit mode")).toBeInTheDocument();
    expect(screen.queryByLabelText("Split mode")).not.toBeInTheDocument();
  });

  it("keeps the Split button for markdown files", () => {
    renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0" });
    expect(screen.getByLabelText("Split mode")).toBeInTheDocument();
  });

  describe("context menu", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      document.documentElement.dir = "";
    });

    const rightClick = (name: string, at = { clientX: 120, clientY: 30 }) => {
      const tabEl = screen.getByRole("button", { name }).closest(".tab-item") as HTMLElement;
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, ...at });
      fireEvent(tabEl, event);
      return event;
    };

    it("opens the menu at the cursor and suppresses the native one", () => {
      renderTabBar({ tabs: makeTabs(3), activeTabId: "tab-0" });
      const event = rightClick("file1.md");
      expect(event.defaultPrevented).toBe(true);
      const menu = screen.getByRole("menu");
      expect(menu).toHaveStyle({ left: "120px", top: "30px" });
      expect(screen.getByRole("menuitem", { name: "Close Others" })).toBeInTheDocument();
    });

    // The Menu key raises contextmenu with no pointer position (0,0 on WebKit),
    // which would otherwise pin the menu to the viewport corner.
    it("anchors a keyboard-raised menu to the tab", () => {
      renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0" });
      const tabEl = screen
        .getByRole("button", { name: "file0.md" })
        .closest(".tab-item") as HTMLElement;
      vi.spyOn(tabEl, "getBoundingClientRect").mockReturnValue({
        left: 8,
        bottom: 34,
      } as DOMRect);

      rightClick("file0.md", { clientX: 0, clientY: 0 });
      expect(screen.getByRole("menu")).toHaveStyle({ left: "8px", top: "34px" });
    });

    it("opens toward the left in a right-to-left locale", () => {
      document.documentElement.dir = "rtl";
      renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0" });
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        width: 200,
        height: 60,
      } as DOMRect);
      rightClick("file0.md", { clientX: 500, clientY: 30 });
      expect(screen.getByRole("menu")).toHaveStyle({ left: "300px" });
    });

    // The menu acts on the tab under the cursor, not on the active one.
    it("closes the tabs after the right-clicked tab, not the active tab", () => {
      const closeTabs = vi.fn();
      renderTabBar({ tabs: makeTabs(3), activeTabId: "tab-2", closeTabs });
      rightClick("file0.md");
      fireEvent.click(screen.getByRole("menuitem", { name: "Close to the Right" }));
      expect(closeTabs).toHaveBeenCalledWith(["tab-1", "tab-2"]);
    });

    it("closes the menu after running an action", () => {
      renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0" });
      rightClick("file0.md");
      fireEvent.click(screen.getByRole("menuitem", { name: "Close All" }));
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("drops the menu when the right-clicked tab disappears under it", () => {
      const { rerender, value, plugins } = renderTabBar({
        tabs: makeTabs(2),
        activeTabId: "tab-0",
      });
      rightClick("file1.md");
      expect(screen.getByRole("menu")).toBeInTheDocument();

      rerender(
        <Wrapper
          value={{ ...value, tabs: [makeFileTab(0)] }}
          sidebar={sidebarLayoutValue()}
          plugins={plugins}
        >
          <TabBar onToggleAIChat={null} onOpenPalette={vi.fn()} />
        </Wrapper>,
      );
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("closes the menu on Escape", () => {
      renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0" });
      rightClick("file0.md");
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("takes focus and returns it to the tab", () => {
      renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-0" });
      rightClick("file1.md");
      expect(screen.getByRole("menu", { name: "file1.md" })).toHaveFocus();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.getByRole("button", { name: "file1.md" })).toHaveFocus();
    });
  });
});

describe("TabBar with one document open", () => {
  const workspace = { root: "/path", expanded: new Set<string>(), nodes: new Map() };

  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.dir = "";
  });

  it("names where the document lives instead of showing a strip", () => {
    const { container } = renderTabBar({ tabs: makeTabs(1), activeTabId: "tab-0", workspace });
    const crumb = container.querySelector(".tab-breadcrumb");
    expect(crumb?.querySelector(".tab-breadcrumb-folder")?.textContent).toBe("to");
    expect(crumb?.querySelector(".tab-breadcrumb-name")?.textContent).toBe("file0.md");
    expect(crumb).toHaveAttribute("title", "/path/to/file0.md");
    expect(container.querySelector(".tab-item")).toBeNull();
    expect(container.querySelector(".tab-strip")).toBeNull();
  });

  it("names only the file when it lies outside the workspace", () => {
    const { container } = renderTabBar({
      tabs: makeTabs(1),
      activeTabId: "tab-0",
      workspace: { ...workspace, root: "/elsewhere" },
    });
    expect(container.querySelector(".tab-breadcrumb-folder")).toBeNull();
    expect(container.querySelector(".tab-breadcrumb-name")?.textContent).toBe("file0.md");
  });

  it("closes the document on a middle-click of its name, and on no other button", () => {
    const closeTab = vi.fn();
    const { container } = renderTabBar({ tabs: makeTabs(1), activeTabId: "tab-0", closeTab });
    const crumb = container.querySelector(".tab-breadcrumb") as HTMLElement;
    fireEvent(crumb, new MouseEvent("auxclick", { bubbles: true, button: 2 }));
    expect(closeTab).not.toHaveBeenCalled();
    fireEvent(crumb, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(closeTab).toHaveBeenCalledWith("tab-0");
  });

  it("opens the tab's menu from its name", () => {
    const { container } = renderTabBar({ tabs: makeTabs(1), activeTabId: "tab-0" });
    fireEvent.contextMenu(container.querySelector(".tab-breadcrumb") as HTMLElement);
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  // The only tab has no strip, so its name is the handle a keyboard reaches.
  it("opens the tab's menu from the name button, focused, and closes the tab from it", () => {
    const closeTabs = vi.fn();
    renderTabBar({ tabs: makeTabs(1), activeTabId: "tab-0", closeTabs });
    const name = screen.getByRole("button", { name: "Actions for file0.md" });
    fireEvent.click(name);
    const menu = screen.getByRole("menu");
    expect(menu).toContainElement(document.activeElement as HTMLElement);
    fireEvent.click(screen.getByRole("menuitem", { name: "Close" }));
    expect(closeTabs).toHaveBeenCalledWith(["tab-0"]);
    expect(name).toHaveFocus();
  });

  it("drops the name's menu from the button's right edge in a right-to-left locale", () => {
    document.documentElement.dir = "rtl";
    renderTabBar({ tabs: makeTabs(1), activeTabId: "tab-0" });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 100,
      right: 500,
      bottom: 40,
      width: 200,
      height: 60,
    } as DOMRect);

    fireEvent.click(screen.getByRole("button", { name: "Actions for file0.md" }));
    expect(screen.getByRole("menu")).toHaveStyle({ left: "300px", top: "40px" });
  });

  it("keeps naming the active document once a second tab brings the strip", () => {
    const { container } = renderTabBar({ tabs: makeTabs(2), activeTabId: "tab-1" });
    expect(container.querySelectorAll(".tab-strip .tab-item")).toHaveLength(2);
    expect(container.querySelector(".tab-breadcrumb-name")?.textContent).toBe("file1.md");
  });
});

describe("TabBar controls", () => {
  it("groups the three modes in one switch, apart from the other actions", () => {
    const { container } = renderTabBar({ tabs: makeTabs(1), activeTabId: "tab-0" });
    const modes = container.querySelector(".mode-switch") as HTMLElement;
    expect([...modes.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual([
      "View mode",
      "Edit mode",
      "Split mode",
    ]);
    expect(modes).not.toContainElement(screen.getByRole("button", { name: "Command palette" }));
  });

  it("walks the modes with the arrow keys, wrapping at either end", () => {
    renderTabBar({ tabs: makeTabs(1), activeTabId: "tab-0" });
    const modes = screen.getByRole("toolbar", { name: "Document mode" });
    const mode = (name: string) => screen.getByRole("button", { name });
    mode("View mode").focus();
    // false: the key is taken, so it does not also scroll the page.
    expect(fireEvent.keyDown(modes, { key: "ArrowRight" })).toBe(false);
    expect(mode("Edit mode")).toHaveFocus();
    fireEvent.keyDown(modes, { key: "ArrowLeft" });
    fireEvent.keyDown(modes, { key: "ArrowLeft" });
    expect(mode("Split mode")).toHaveFocus();
    fireEvent.keyDown(modes, { key: "ArrowDown" });
    for (const modifier of ["altKey", "ctrlKey", "metaKey"]) {
      expect(fireEvent.keyDown(modes, { key: "ArrowRight", [modifier]: true })).toBe(true);
    }
    expect(mode("Split mode")).toHaveFocus();
  });

  it("walks the modes the other way where the control runs right to left", () => {
    renderTabBar({ tabs: makeTabs(1), activeTabId: "tab-0" });
    const modes = screen.getByRole("toolbar", { name: "Document mode" });
    document.documentElement.dir = "rtl";
    screen.getByRole("button", { name: "View mode" }).focus();
    fireEvent.keyDown(modes, { key: "ArrowLeft" });
    document.documentElement.dir = "";
    expect(screen.getByRole("button", { name: "Edit mode" })).toHaveFocus();
  });

  it.each([
    [true, "true"],
    [false, null],
  ])("marks the chat button while the panel is open (%s)", (aiChatOpen, active) => {
    render(
      <Wrapper
        value={buildContext({ tabs: makeTabs(1), activeTabId: "tab-0" })}
        sidebar={sidebarLayoutValue()}
        plugins={pluginsContextValue({})}
      >
        <TabBar onToggleAIChat={vi.fn()} aiChatOpen={aiChatOpen} onOpenPalette={vi.fn()} />
      </Wrapper>,
    );
    expect(screen.getByRole("button", { name: "AI Chat" }).getAttribute("data-active")).toBe(
      active,
    );
  });
});
