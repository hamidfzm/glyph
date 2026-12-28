import { platform } from "@tauri-apps/plugin-os";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppMenuContext, type AppMenuContextValue } from "@/contexts/AppMenuContext";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import type { TabsContextValue } from "@/contexts/TabsContext";
import { appMenuValue } from "@/test/fixtures/appMenu";
import { makeWorkspace } from "@/test/fixtures/sidebar";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { TabsWrapper, tabsContextValue } from "@/test/fixtures/tabsContext";
import { TitleBar } from "./TitleBar";

const win = vi.hoisted(() => ({
  isMaximized: vi.fn(() => Promise.resolve(false)),
  isFullscreen: vi.fn(() => Promise.resolve(false)),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => win }));

interface RenderOpts {
  menu?: AppMenuContextValue | null;
  tabs?: Partial<TabsContextValue>;
  sidebar?: Parameters<typeof sidebarLayoutValue>[0];
}

async function renderTitleBar({ menu = null, tabs, sidebar }: RenderOpts = {}) {
  const { container } = render(
    <AppMenuContext.Provider value={menu}>
      <TabsWrapper value={tabsContextValue(tabs)}>
        <SidebarLayoutContext.Provider value={sidebarLayoutValue(sidebar)}>
          <TitleBar />
        </SidebarLayoutContext.Provider>
      </TabsWrapper>
    </AppMenuContext.Provider>,
  );
  await act(async () => {});
  return container.querySelector(".window-bar") as HTMLElement;
}

const button = (name: string) => screen.queryByRole("button", { name });

describe("TitleBar", () => {
  beforeEach(() => win.isFullscreen.mockResolvedValue(false));
  afterEach(() => vi.mocked(platform).mockReturnValue("macos"));

  it("drags the window by its empty parts", async () => {
    expect(await renderTitleBar()).toHaveAttribute("data-tauri-drag-region", "deep");
  });

  it("leaves room for the traffic lights on macOS, and draws no buttons of its own", async () => {
    const bar = await renderTitleBar();
    expect(bar).toHaveAttribute("data-traffic-lights");
    expect(button("Close")).toBeNull();
    expect(button("Glyph menu")).toBeNull();
  });

  it("takes that room back in fullscreen, which hides the traffic lights", async () => {
    win.isFullscreen.mockResolvedValue(true);
    expect(await renderTitleBar()).not.toHaveAttribute("data-traffic-lights");
  });

  it("holds the app menu and the window's buttons on Windows", async () => {
    vi.mocked(platform).mockReturnValue("windows");
    const bar = await renderTitleBar({ menu: appMenuValue() });
    expect(bar).not.toHaveAttribute("data-traffic-lights");
    expect(bar).toContainElement(button("Glyph menu"));
    expect(bar).toContainElement(button("Close"));
  });

  it("opens the app menu from its button", async () => {
    const menu = appMenuValue();
    await renderTitleBar({ menu });
    fireEvent.click(screen.getByRole("button", { name: "Glyph menu" }));
    expect(menu.open).toHaveBeenCalledOnce();
  });

  it("lets a click on the button close the menu its press already closed", async () => {
    const menu = appMenuValue({ isOpen: true });
    await renderTitleBar({ menu });
    const menuButton = screen.getByRole("button", { name: "Glyph menu" });
    fireEvent.pointerDown(menuButton);
    fireEvent.click(menuButton, { detail: 1 });
    expect(menu.open).not.toHaveBeenCalled();
    expect(menu.close).toHaveBeenCalledOnce();
  });

  it("opens the menu from the keyboard after a press that was released elsewhere", async () => {
    const menu = appMenuValue({ isOpen: true });
    await renderTitleBar({ menu });
    const menuButton = screen.getByRole("button", { name: "Glyph menu" });
    fireEvent.pointerDown(menuButton);
    fireEvent.click(menuButton, { detail: 0 });
    expect(menu.open).toHaveBeenCalledOnce();
  });

  it.each([
    [true, "Hide files sidebar"],
    [false, "Show files sidebar"],
  ])("toggles the files sidebar of a workspace (shown: %s)", async (filesVisible, name) => {
    const toggleFiles = vi.fn();
    await renderTitleBar({
      tabs: { workspace: makeWorkspace() },
      sidebar: { filesVisible, toggleFiles },
    });
    fireEvent.click(screen.getByRole("button", { name }));
    expect(toggleFiles).toHaveBeenCalledOnce();
  });

  it("has no sidebar to toggle without a workspace", async () => {
    await renderTitleBar();
    expect(button("Hide files sidebar") ?? button("Show files sidebar")).toBeNull();
  });

  it.each([
    ["ltr", 100],
    ["rtl", -100],
  ])("turns the wheel into a scroll towards the later tabs (%s)", async (dir, scrolled) => {
    document.documentElement.dir = dir;
    const bar = await renderTitleBar();
    const strip = bar.querySelector(".tab-bar-scroll") as HTMLElement;
    fireEvent.wheel(strip, { deltaY: 100 });
    expect(strip.scrollLeft).toBe(scrolled);
    // The browser scrolls sideways by itself.
    fireEvent.wheel(strip, { deltaX: 40, deltaY: 10 });
    expect(strip.scrollLeft).toBe(scrolled);
    document.documentElement.dir = "";
  });

  it("starts a document from the plus button", async () => {
    const newDocument = vi.fn();
    await renderTitleBar({ tabs: { newDocument } });
    fireEvent.click(screen.getByRole("button", { name: "New Document" }));
    expect(newDocument).toHaveBeenCalledOnce();
  });
});
