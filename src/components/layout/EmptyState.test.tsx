import { platform } from "@tauri-apps/plugin-os";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { TabsContext, type TabsContextValue } from "@/contexts/TabsContext";
import { useSettings } from "@/hooks/useSettings";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { registerBoardView } from "@/test/fixtures/boardView";
import { makeWorkspace } from "@/test/fixtures/sidebar";
import { tabsContextValue } from "@/test/fixtures/tabsContext";
import { EmptyState } from "./EmptyState";

vi.mock("@/hooks/useSettings", () => ({ useSettings: vi.fn() }));

const RECENT = ["/notes/work/plan.md", "/notes/board.canvas"];

const FOLDERS = ["/notes/work", "/notes/خانه"];

function useStoredSettings(
  recentFiles: string[],
  overrides: Record<string, string> = {},
  recentWorkspaces: string[] = [],
) {
  vi.mocked(useSettings).mockReturnValue({
    settings: {
      ...DEFAULT_SETTINGS,
      behavior: { ...DEFAULT_SETTINGS.behavior, recentFiles, recentWorkspaces },
      keybindings: { ...DEFAULT_SETTINGS.keybindings, overrides },
    },
  } as ReturnType<typeof useSettings>);
}

function renderEmptyState(overrides: Partial<TabsContextValue> = {}) {
  const tabs = tabsContextValue(overrides);
  render(
    <TabsContext.Provider value={tabs}>
      <EmptyState />
    </TabsContext.Provider>,
  );
  return tabs;
}

const row = (name: RegExp) => screen.getByRole("button", { name });

beforeEach(() => useStoredSettings([]));

afterEach(() => {
  vi.mocked(platform).mockReturnValue("macos");
});

describe("EmptyState", () => {
  it("names the app and says how to begin", () => {
    renderEmptyState();
    expect(screen.getByRole("heading", { level: 2, name: "Glyph" })).toBeInTheDocument();
    expect(
      screen.getByText("Open a Markdown file to start reading, or drop one here."),
    ).toBeInTheDocument();
  });

  it.each([
    ["macos", "⌘O"],
    ["windows", "Ctrl+O"],
    ["linux", "Ctrl+O"],
  ] as const)("shows the shortcut the way %s writes it", (os, keys) => {
    vi.mocked(platform).mockReturnValue(os);
    renderEmptyState();
    expect(row(/^Open File/)).toHaveTextContent(`Open File${keys}`);
  });

  it("shows the shortcut the reader rebound a command to", () => {
    vi.mocked(platform).mockReturnValue("windows");
    useStoredSettings([], { open: "CmdOrCtrl+J" });
    renderEmptyState();
    expect(row(/^Open File/)).toHaveTextContent("Open FileCtrl+J");
  });

  it.each([
    [/^New Document/, "newDocument"],
    [/^Open File/, "openFileDialog"],
    [/^Open Folder/, "openFolder"],
    [/^New Workspace/, "createWorkspace"],
  ] as const)("%s runs its action", (name, action) => {
    const tabs = renderEmptyState();
    fireEvent.click(row(name));
    expect(tabs[action]).toHaveBeenCalledOnce();
  });

  it("lists the recent files by name and folder, and opens one by its path", () => {
    useStoredSettings(RECENT);
    const tabs = renderEmptyState();

    expect(screen.getByRole("heading", { name: "Recent Files" })).toBeInTheDocument();
    const plan = row(/^plan\.md/);
    expect(plan).toHaveTextContent("plan.mdwork");
    expect(plan).toHaveAttribute("title", RECENT[0]);
    // Or 2026-12-16.md reads as md.2026-12-16 in a right-to-left language.
    expect(screen.getByText("plan.md")).toHaveAttribute("dir", "auto");
    fireEvent.click(row(/^board\.canvas/));
    expect(tabs.openFile).toHaveBeenCalledWith(RECENT[1]);
  });

  it("lists the recent workspaces by name and folder, and opens one by its path", () => {
    useStoredSettings([], {}, FOLDERS);
    const tabs = renderEmptyState();

    expect(screen.getByRole("heading", { name: "Recent Workspaces" })).toBeInTheDocument();
    const work = row(/^work/);
    expect(work).toHaveTextContent("worknotes");
    expect(work).toHaveAttribute("title", FOLDERS[0]);
    expect(screen.getByText("خانه")).toHaveAttribute("dir", "auto");
    expect(within(work).getByText("notes", { selector: "bdi" })).toBeInTheDocument();
    fireEvent.click(work);
    expect(tabs.openWorkspace).toHaveBeenCalledExactlyOnceWith(FOLDERS[0]);
    // Which would adopt it here, past the window routing and its grant check.
    expect(tabs.openFolder).not.toHaveBeenCalled();
  });

  it("keeps to one centered column until there are files for the second", () => {
    useStoredSettings([], {}, FOLDERS);
    renderEmptyState();
    const block = screen.getByRole("banner").parentElement;
    expect(block).toHaveClass("w-[min(440px,100%)]", "m-auto");
  });

  it("leaves the open workspace out of the recent ones", () => {
    const workspace = makeWorkspace();
    useStoredSettings([], {}, [workspace.root]);
    renderEmptyState({ workspace });
    expect(screen.queryByText("Recent Workspaces")).not.toBeInTheDocument();
  });

  it("shows a new document's entry under the icon its plugin gives it", () => {
    onTestFinished(
      registerBoardView({
        create: { title: () => "New Board", icon: "<svg><rect /></svg>", content: "{}" },
      }),
    );
    renderEmptyState({ workspace: makeWorkspace() });
    expect(row(/^New Board/).querySelector("[data-plugin-icon]")).toBeInTheDocument();
  });

  it("shows a recent file under the icon its plugin view brings", () => {
    useStoredSettings(RECENT);
    renderEmptyState();
    const icon = () => row(/^board\.canvas/).querySelector("[data-plugin-icon]");
    expect(icon()).toBeNull();
    let remove = () => {};
    act(() => {
      remove = registerBoardView();
    });
    expect(icon()).toBeInTheDocument();
    act(() => remove());
    expect(icon()).toBeNull();
  });

  it("has no recent section with nothing to list", () => {
    renderEmptyState();
    expect(screen.queryByText("Recent Files")).not.toBeInTheDocument();
  });

  it("offers a phone only what works there", () => {
    vi.mocked(platform).mockReturnValue("android");
    useStoredSettings(RECENT, {}, FOLDERS);
    const tabs = renderEmptyState();

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "New Document",
      "Open File",
    ]);
    fireEvent.click(row(/^Open File/));
    expect(tabs.openFileDialog).toHaveBeenCalledOnce();
  });

  it("starts notes in the open folder instead, next to the recent files", () => {
    useStoredSettings(RECENT);
    const tabs = renderEmptyState({ workspace: makeWorkspace() });

    expect(screen.getByText("No file open in this folder")).toBeInTheDocument();
    // Nothing else on a desktop shows it.
    expect(document.querySelector("header svg")).toBeInTheDocument();
    expect(screen.getByText("Pick a file from the sidebar to start reading.")).toBeInTheDocument();
    expect(screen.queryByText("New Document")).not.toBeInTheDocument();
    expect(screen.queryByText("Open File")).not.toBeInTheDocument();
    expect(row(/^plan\.md/)).toBeInTheDocument();

    fireEvent.click(row(/^New Note/));
    expect(tabs.createNoteInWorkspace).toHaveBeenCalledOnce();
  });

  it("offers a new document of each type a plugin's view can create", () => {
    const tabs = renderEmptyState({ workspace: makeWorkspace() });
    expect(screen.queryByText("New Board")).not.toBeInTheDocument();
    let remove = () => {};
    act(() => {
      remove = registerBoardView();
    });
    expect(row(/^New Board/).querySelector("svg")).toBeInTheDocument();
    fireEvent.click(row(/^New Board/));
    expect(tabs.createDocumentInWorkspace).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "board" }),
    );
    act(() => remove());
    expect(screen.queryByText("New Board")).not.toBeInTheDocument();
  });
});
