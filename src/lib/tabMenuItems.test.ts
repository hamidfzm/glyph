import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileTab, PluginTab, Tab } from "@/lib/tabs";
import type { ContextMenuActionItem } from "./contextMenuItems";
import { isMobilePlatform } from "./platform";
import { buildTabMenuItems } from "./tabMenuItems";

vi.mock("./platform", () => ({ isMobilePlatform: vi.fn(() => false) }));

// The builder only reads ids, kinds, paths, and the virtual flag, so the tab
// fixtures stay thin.
const fileTab = (i: number, virtual = false): FileTab =>
  ({
    id: `tab-${i}`,
    kind: "file",
    file: { path: virtual ? `Untitled-${i}` : `/p/file${i}.md`, virtual },
  }) as FileTab;

const pluginTab = (i: number): PluginTab => ({
  id: `tab-${i}`,
  kind: "plugin",
  view: "notes/board",
  root: "/p",
  file: null,
});

const tabs = (count: number): Tab[] => Array.from({ length: count }, (_, i) => fileTab(i));

// The real `t` is not needed: the builder just labels items, so echoing the key
// keeps the assertions readable.
const t = ((key: string) => key) as unknown as Parameters<typeof buildTabMenuItems>[4];

function labels(items: ReturnType<typeof buildTabMenuItems>): string[] {
  return items.filter((item) => item.kind !== "separator").map((item) => item.label);
}

function select(items: ReturnType<typeof buildTabMenuItems>, label: string): void {
  const item = items.find((i) => i.kind === "action" && i.label === label) as ContextMenuActionItem;
  item.onSelect();
}

describe("buildTabMenuItems", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(invoke).mockResolvedValue(undefined);
  });

  it("returns nothing when the target tab is gone", () => {
    expect(buildTabMenuItems(tabs(2), "missing", vi.fn(), vi.fn(), t)).toEqual([]);
  });

  it("omits Close to the Left on the first tab", () => {
    const items = labels(buildTabMenuItems(tabs(3), "tab-0", vi.fn(), vi.fn(), t));
    expect(items).toContain("tabBar.contextMenu.closeToRight");
    expect(items).not.toContain("tabBar.contextMenu.closeToLeft");
  });

  it("omits Close to the Right on the last tab", () => {
    const items = labels(buildTabMenuItems(tabs(3), "tab-2", vi.fn(), vi.fn(), t));
    expect(items).toContain("tabBar.contextMenu.closeToLeft");
    expect(items).not.toContain("tabBar.contextMenu.closeToRight");
  });

  it("offers only Close when a single tab is open", () => {
    const items = labels(buildTabMenuItems(tabs(1), "tab-0", vi.fn(), vi.fn(), t));
    expect(items).toEqual([
      "tabBar.contextMenu.close",
      "fileTree.openInNewWindow",
      "fileTree.copyAbsolutePath",
      "fileTree.reveal",
    ]);
  });

  it("opens the target tab's file in a new window", () => {
    const openInNewWindow = vi.fn();
    const items = buildTabMenuItems(tabs(2), "tab-1", vi.fn(), openInNewWindow, t);

    select(items, "fileTree.openInNewWindow");
    expect(openInNewWindow).toHaveBeenCalledWith("/p/file1.md");
  });

  it("closes the target, the others, and each side with the right ids", () => {
    const closeTabs = vi.fn();
    const items = buildTabMenuItems(tabs(4), "tab-1", closeTabs, vi.fn(), t);

    select(items, "tabBar.contextMenu.close");
    expect(closeTabs).toHaveBeenLastCalledWith(["tab-1"]);

    select(items, "tabBar.contextMenu.closeOthers");
    expect(closeTabs).toHaveBeenLastCalledWith(["tab-0", "tab-2", "tab-3"]);

    select(items, "tabBar.contextMenu.closeToRight");
    expect(closeTabs).toHaveBeenLastCalledWith(["tab-2", "tab-3"]);

    select(items, "tabBar.contextMenu.closeToLeft");
    expect(closeTabs).toHaveBeenLastCalledWith(["tab-0"]);

    select(items, "tabBar.contextMenu.closeAll");
    expect(closeTabs).toHaveBeenLastCalledWith(["tab-0", "tab-1", "tab-2", "tab-3"]);
  });

  it("copies the target tab's path", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    select(buildTabMenuItems(tabs(2), "tab-1", vi.fn(), vi.fn(), t), "fileTree.copyAbsolutePath");
    expect(writeText).toHaveBeenCalledWith("/p/file1.md");
    vi.unstubAllGlobals();
  });

  it("reveals the target tab's file in the OS file manager", () => {
    select(buildTabMenuItems(tabs(1), "tab-0", vi.fn(), vi.fn(), t), "fileTree.reveal");
    expect(invoke).toHaveBeenCalledWith("reveal_path", { path: "/p/file0.md" });
  });

  it("tolerates a reveal the OS refuses", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("no such file"));
    select(buildTabMenuItems(tabs(1), "tab-0", vi.fn(), vi.fn(), t), "fileTree.reveal");
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith("reveal_path", { path: "/p/file0.md" });
  });

  // A virtual buffer's path is its "Untitled-N" title, which is neither worth
  // copying nor revealable.
  it("hides the path items for an unsaved document", () => {
    const items = labels(buildTabMenuItems([fileTab(0, true)], "tab-0", vi.fn(), vi.fn(), t));
    expect(items).toEqual(["tabBar.contextMenu.close"]);
  });

  it("hides the path items for a plugin tab, which has no single file", () => {
    const items = labels(
      buildTabMenuItems([fileTab(0), pluginTab(1)], "tab-1", vi.fn(), vi.fn(), t),
    );
    expect(items).not.toContain("fileTree.copyAbsolutePath");
    expect(items).not.toContain("fileTree.reveal");
    expect(items).toContain("tabBar.contextMenu.close");
  });
});

describe("buildTabMenuItems on mobile", () => {
  it("omits Open in new window, which mobile cannot do", () => {
    // Tauri cannot build a second webview window there, and the action closes
    // the source tab before spawning, so offering it would just lose the tab.
    vi.mocked(isMobilePlatform).mockReturnValue(true);
    const items = labels(buildTabMenuItems(tabs(2), "tab-1", vi.fn(), vi.fn(), t));
    expect(items).not.toContain("fileTree.openInNewWindow");
    expect(items).toContain("tabBar.contextMenu.close");
  });
});
