import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SidebarLayoutContext,
  type SidebarLayoutContextValue,
} from "@/contexts/SidebarLayoutContext";
import { TabsContext, type TabsContextValue } from "@/contexts/TabsContext";
import type { AppModals } from "@/hooks/useAppModals";
import type { FocusMode } from "@/hooks/useFocusMode";
import { useMenuHandlers } from "@/hooks/useMenuHandlers";
import { useSettings } from "@/hooks/useSettings";
import type { ShellControllers } from "@/hooks/useShellControllers";
import { coverApp } from "@/lib/appCover";
import { registerDocumentView } from "@/lib/plugins/documentViews";
import { DEFAULT_SETTINGS, EDITOR_MODE } from "@/lib/settings";
import { makeWorkspace } from "@/test/fixtures/sidebar";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { tabsContextValue } from "@/test/fixtures/tabsContext";

function makeModals(): AppModals {
  return {
    settingsOpen: false,
    settingsTab: "appearance",
    workspaceSettingsTab: null,
    settingsOnTop: false,
    setSettingsTab: vi.fn(),
    setWorkspaceSettingsTab: vi.fn(),
    openSettings: vi.fn(),
    closeSettings: vi.fn(),
    openSyncSettings: vi.fn(),
    openWorkspaceSettings: vi.fn(),
    closeWorkspaceSettings: vi.fn(),
    openPlugins: vi.fn(),
  };
}

// The hook reads only a handful of controller fields, so the rest stay absent.
function makeControllers(
  zoomActions?: ShellControllers["zoomActions"],
  panelOpen = false,
): ShellControllers {
  return {
    aiController: { runAction: vi.fn(), togglePanel: vi.fn(), panelOpen },
    readAloud: { toggle: vi.fn() },
    printDoc: vi.fn(),
    exporters: {
      exportHtml: vi.fn(),
      exportDocx: vi.fn(),
      exportEpub: vi.fn(),
      exportPdf: vi.fn(),
    },
    siteExporter: { exportWebsite: vi.fn() },
    zoomActions,
  } as unknown as ShellControllers;
}

const updateSettings = vi.fn();

vi.mock("@/hooks/useSettings", () => ({ useSettings: vi.fn() }));

let sidebar: SidebarLayoutContextValue;

beforeEach(() => {
  updateSettings.mockClear();
  sidebar = sidebarLayoutValue();
  vi.mocked(useSettings).mockReturnValue({
    settings: DEFAULT_SETTINGS,
    updateSettings,
    resetSettings: vi.fn(),
    flushSettings: vi.fn(),
    loaded: true,
  });
});

function renderHandlers(
  tabs: Partial<TabsContextValue> = {},
  controllers = makeControllers({ zoomIn: vi.fn(), zoomOut: vi.fn(), zoomReset: vi.fn() }),
  focusMode: FocusMode = { active: false, toggle: vi.fn(), leave: vi.fn() },
) {
  const onSearchWorkspace = vi.fn();
  const modals = makeModals();
  const value = tabsContextValue(tabs);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TabsContext.Provider value={value}>
      <SidebarLayoutContext.Provider value={sidebar}>{children}</SidebarLayoutContext.Provider>
    </TabsContext.Provider>
  );
  const { result } = renderHook(
    () => useMenuHandlers({ modals, controllers, onFind: vi.fn(), onSearchWorkspace, focusMode }),
    {
      wrapper,
    },
  );
  return { handlers: result.current, value, controllers, modals, focusMode, onSearchWorkspace };
}

describe("useMenuHandlers", () => {
  it("commits the field of a plugin's editable view before it saves", () => {
    document.body.innerHTML = "<div data-editable-view><input></div>";
    const field = document.querySelector("input") as HTMLInputElement;
    const order: string[] = [];
    field.addEventListener("blur", () => order.push("commit"));
    field.focus();
    const saveDocument = vi.fn(async () => order.push("save") > 0);
    renderHandlers({ activeTabId: "tab-1", saveDocument }).handlers.save();
    document.body.innerHTML = "";
    expect(order).toEqual(["commit", "save"]);
  });

  it("leaves the caret in the field it saved", () => {
    document.body.innerHTML = "<div data-editable-view><input></div>";
    const field = document.querySelector("input") as HTMLInputElement;
    field.focus();
    renderHandlers({ activeTabId: "tab-1" }).handlers.save();
    expect(field).toHaveFocus();
    document.body.innerHTML = "";
  });

  it("commits the field of a plugin's editable view before it changes the mode", () => {
    document.body.innerHTML = "<div data-editable-view><input></div>";
    const field = document.querySelector("input") as HTMLInputElement;
    const order: string[] = [];
    field.addEventListener("blur", () => order.push("commit"));
    field.focus();
    const setTabMode = vi.fn(() => void order.push("mode"));
    renderHandlers({ activeTabId: "tab-1", setTabMode }).handlers.toggleEdit();
    document.body.innerHTML = "";
    expect(order).toEqual(["commit", "mode"]);
  });

  it("saves the active document, and does nothing without one", () => {
    const withTab = renderHandlers({ activeTabId: "tab-1" });
    withTab.handlers.save();
    expect(withTab.value.saveDocument).toHaveBeenCalledWith("tab-1");

    const noTab = renderHandlers();
    noTab.handlers.save();
    expect(noTab.value.saveDocument).not.toHaveBeenCalled();
  });

  it("cycles the active tab's editor mode, and does nothing without one", () => {
    const withTab = renderHandlers({
      activeTabId: "tab-1",
      activeFile: { path: "/ws/one.md", mode: EDITOR_MODE.view } as TabsContextValue["activeFile"],
    });
    withTab.handlers.toggleEdit();
    expect(withTab.value.setTabMode).toHaveBeenCalledWith("tab-1", EDITOR_MODE.edit);

    const noTab = renderHandlers();
    noTab.handlers.toggleEdit();
    expect(noTab.value.setTabMode).not.toHaveBeenCalled();
  });

  it("stops at split between edit and view for a document the app edits", () => {
    const activeFile = {
      path: "/ws/one.md",
      mode: EDITOR_MODE.edit,
    } as TabsContextValue["activeFile"];
    const { handlers, value } = renderHandlers({ activeTabId: "tab-1", activeFile });
    handlers.toggleEdit();
    expect(value.setTabMode).toHaveBeenCalledWith("tab-1", EDITOR_MODE.split);
  });

  // Such a view draws split as edit, so a stop there would end the typing and
  // leave the board in edit mode, where the next Backspace deletes the card.
  it.each([
    ["editable", undefined, EDITOR_MODE.edit],
    ["editable", EDITOR_MODE.view, EDITOR_MODE.edit],
    ["editable", EDITOR_MODE.edit, EDITOR_MODE.view],
    ["editable", EDITOR_MODE.split, EDITOR_MODE.view],
    ["read-only", EDITOR_MODE.edit, EDITOR_MODE.split],
  ])("takes a plugin's %s view from %s mode to %s", (kind, mode, next) => {
    const removeView = registerDocumentView({
      pluginId: "demo",
      id: "board",
      extensions: ["board"],
      language: "json",
      title: () => "Board",
      editable: kind === "editable",
      mount: () => {},
    });
    const activeFile = { path: "/ws/one.board", mode } as TabsContextValue["activeFile"];
    const { handlers, value } = renderHandlers({ activeTabId: "tab-1", activeFile });
    handlers.toggleEdit();
    removeView();
    expect(value.setTabMode).toHaveBeenCalledWith("tab-1", next);
  });

  // A graph tab is active but carries no file, so there is no mode to read.
  it("treats a tab with no file as view mode when cycling", () => {
    const { handlers, value } = renderHandlers({ activeTabId: "tab-1", activeFile: null });
    handlers.toggleEdit();
    expect(value.setTabMode).toHaveBeenCalledWith("tab-1", EDITOR_MODE.edit);
  });

  it("toggles autosave to the opposite of the stored setting", () => {
    const { handlers } = renderHandlers();
    handlers.toggleAutoSave();
    // SettingsContext's default has autosave on, so the menu item turns it off.
    expect(updateSettings).toHaveBeenCalledWith("behavior.autoSave", false);
  });

  it("routes the zoom commands to the active surface", () => {
    const zoomActions = { zoomIn: vi.fn(), zoomOut: vi.fn(), zoomReset: vi.fn() };
    const { handlers } = renderHandlers({}, makeControllers(zoomActions));

    handlers.zoomIn();
    handlers.zoomOut();
    handlers.zoomReset();

    expect(zoomActions.zoomIn).toHaveBeenCalled();
    expect(zoomActions.zoomOut).toHaveBeenCalled();
    expect(zoomActions.zoomReset).toHaveBeenCalled();
  });

  // Nothing focused registers a zoom target, so the menu items must be inert
  // rather than throwing on a missing surface.
  it("ignores the zoom commands when no surface is registered", () => {
    const { handlers } = renderHandlers({}, makeControllers(undefined));
    expect(() => {
      handlers.zoomIn();
      handlers.zoomOut();
      handlers.zoomReset();
    }).not.toThrow();
  });

  it("closes the active tab and opens each modal through the shared state", () => {
    const { handlers, value, modals } = renderHandlers({ activeTabId: "tab-1" });

    handlers.closeTab();
    expect(value.closeTab).toHaveBeenCalledWith("tab-1");

    const noTab = renderHandlers();
    noTab.handlers.closeTab();
    expect(noTab.value.closeTab).not.toHaveBeenCalled();

    handlers.openSettings();
    handlers.managePlugins();
    handlers.workspaceSettings();
    expect(modals.openSettings).toHaveBeenCalled();
    expect(modals.openPlugins).toHaveBeenCalled();
    expect(modals.openWorkspaceSettings).toHaveBeenCalled();
  });

  it("keeps the document behind a dialog open for the native menu's Close Tab", () => {
    const { handlers, value } = renderHandlers({ activeTabId: "tab-1" });
    const uncover = coverApp("above");
    handlers.closeTab();
    uncover();
    expect(value.closeTab).not.toHaveBeenCalled();
  });

  it("opens a folder with no argument, so the window manager routes the choice", () => {
    const { handlers, value } = renderHandlers();
    handlers.openFolder();
    expect(value.openFolder).toHaveBeenCalledWith();
  });

  it("toggles a panel, and nothing else, outside focus mode", () => {
    const { handlers, controllers, focusMode } = renderHandlers();
    handlers.toggleFilesSidebar();
    handlers.toggleOutlineSidebar();
    handlers.aiChat();
    handlers.toggleFocusMode();
    expect(sidebar.toggleFiles).toHaveBeenCalledOnce();
    expect(sidebar.toggleOutline).toHaveBeenCalledOnce();
    expect(controllers.aiController.togglePanel).toHaveBeenCalledOnce();
    expect(focusMode.toggle).toHaveBeenCalledOnce();
    expect(focusMode.leave).not.toHaveBeenCalled();
  });

  // Focus mode hides the panels, so toggling one there asks to see it.
  it.each([
    ["shown", true, 0],
    ["not shown", false, 1],
  ])("leaves focus mode with the panel open when it was %s", (_state, isShown, toggles) => {
    sidebar = sidebarLayoutValue({ filesVisible: isShown, outlineVisible: isShown });
    const focusMode = { active: true, toggle: vi.fn(), leave: vi.fn() };
    const { handlers, controllers } = renderHandlers(
      { workspace: makeWorkspace() },
      makeControllers(undefined, isShown),
      focusMode,
    );

    handlers.toggleFilesSidebar();
    handlers.toggleOutlineSidebar();
    handlers.aiChat();
    expect(focusMode.leave).toHaveBeenCalledTimes(3);
    expect(sidebar.toggleFiles).toHaveBeenCalledTimes(toggles);
    expect(sidebar.toggleOutline).toHaveBeenCalledTimes(toggles);
    expect(controllers.aiController.togglePanel).toHaveBeenCalledTimes(toggles);
  });

  it("leaves focus mode for the commands whose result it would hide", () => {
    const focusMode = { active: true, toggle: vi.fn(), leave: vi.fn() };
    const { handlers, controllers, onSearchWorkspace } = renderHandlers(
      { workspace: makeWorkspace() },
      undefined,
      focusMode,
    );

    handlers.searchWorkspace();
    handlers.resetView();
    handlers.aiAction("explain", "the selected text");
    expect(focusMode.leave).toHaveBeenCalledTimes(3);
    expect(onSearchWorkspace).toHaveBeenCalledOnce();
    expect(sidebar.resetLayout).toHaveBeenCalledOnce();
    expect(controllers.aiController.runAction).toHaveBeenCalledWith("explain", "the selected text");
  });

  it("stays in focus mode for a search that a dialog refuses", () => {
    const focusMode = { active: true, toggle: vi.fn(), leave: vi.fn() };
    const { handlers } = renderHandlers({ workspace: makeWorkspace() }, undefined, focusMode);
    const uncover = coverApp("above");
    handlers.searchWorkspace();
    uncover();
    expect(focusMode.leave).not.toHaveBeenCalled();
  });

  it("stays in focus mode for a files command with no folder open", () => {
    const focusMode = { active: true, toggle: vi.fn(), leave: vi.fn() };
    const { handlers } = renderHandlers({}, undefined, focusMode);
    handlers.searchWorkspace();
    handlers.toggleFilesSidebar();
    expect(focusMode.leave).not.toHaveBeenCalled();
    expect(sidebar.toggleFiles).not.toHaveBeenCalled();
  });
});
