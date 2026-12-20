import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { PluginsContext } from "@/contexts/PluginsContext";
import { type ZoomApi, ZoomApiContext } from "@/contexts/ZoomContext";
import { createRegistry } from "@/lib/plugins/registry";
import type { TabViewEntry } from "@/lib/plugins/types";
import type { PluginTab } from "@/lib/tabs";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { PluginTabView } from "./PluginTabView";

const tab = (root = "/ws"): PluginTab => ({
  id: "tab-1",
  kind: "plugin",
  view: "notes/board",
  root,
  file: null,
});

function boardView(overrides: Partial<TabViewEntry> = {}): TabViewEntry {
  return {
    pluginId: "notes",
    id: "board",
    title: () => "Board",
    mount: (el) => {
      el.textContent = "the board";
    },
    ...overrides,
  };
}

function setUp(views: TabViewEntry[] = []) {
  const tabViews = createRegistry<TabViewEntry>();
  for (const view of views) tabViews.register(view);
  const registerTarget = vi.fn<ZoomApi["registerTarget"]>();
  const zoomApi = { registerTarget } as unknown as ZoomApi;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PluginsContext.Provider value={pluginsContextValue({ tabViews })}>
      <ZoomApiContext.Provider value={zoomApi}>{children}</ZoomApiContext.Provider>
    </PluginsContext.Provider>
  );
  return { tabViews, registerTarget, wrapper };
}

describe("PluginTabView", () => {
  it("mounts the tab's view into a slot that fills the content area", () => {
    const { wrapper } = setUp([boardView()]);
    const { container } = render(<PluginTabView tab={tab()} />, { wrapper });
    const slot = container.querySelector("[data-plugin-slot='board']");
    expect(slot?.textContent).toBe("the board");
    expect(slot?.classList.contains("flex-1")).toBe(true);
  });

  it("renders nothing until the view registers, then mounts it", () => {
    const { tabViews, wrapper } = setUp();
    const { container } = render(<PluginTabView tab={tab()} />, { wrapper });
    expect(container.firstChild).toBeNull();

    act(() => {
      tabViews.register(boardView());
    });
    expect(container.textContent).toBe("the board");
  });

  it("ignores another plugin's view under the same id", () => {
    const { wrapper } = setUp([boardView({ pluginId: "slides" })]);
    const { container } = render(<PluginTabView tab={tab()} />, { wrapper });
    expect(container.firstChild).toBeNull();
  });

  it("runs the view's cleanup when the tab leaves", () => {
    const cleanup = vi.fn();
    const { wrapper } = setUp([
      boardView({ mount: (_el, registerCleanup) => registerCleanup(cleanup) }),
    ]);
    const { unmount } = render(<PluginTabView tab={tab()} />, { wrapper });
    expect(cleanup).not.toHaveBeenCalled();
    unmount();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("mounts the view afresh for another workspace", () => {
    const cleanup = vi.fn();
    const mount = vi.fn<TabViewEntry["mount"]>((_el, registerCleanup) => registerCleanup(cleanup));
    const { wrapper } = setUp([boardView({ mount })]);
    const { rerender } = render(<PluginTabView tab={tab("/ws")} />, { wrapper });
    expect(mount).toHaveBeenCalledOnce();

    rerender(<PluginTabView tab={tab("/other")} />);
    expect(cleanup).toHaveBeenCalledOnce();
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it("routes the View menu's zoom commands to the view while it is mounted", () => {
    const zoom = { in: vi.fn(), out: vi.fn(), reset: vi.fn() };
    const { registerTarget, wrapper } = setUp([boardView({ zoom })]);
    const { unmount } = render(<PluginTabView tab={tab()} />, { wrapper });

    const target = registerTarget.mock.lastCall?.[0];
    target?.zoomIn();
    target?.zoomOut();
    target?.zoomReset();
    expect(zoom.in).toHaveBeenCalledOnce();
    expect(zoom.out).toHaveBeenCalledOnce();
    expect(zoom.reset).toHaveBeenCalledOnce();

    unmount();
    expect(registerTarget).toHaveBeenLastCalledWith(null);
  });

  it("leaves the zoom commands alone for a view without zoom", () => {
    const { registerTarget, wrapper } = setUp([boardView()]);
    render(<PluginTabView tab={tab()} />, { wrapper });
    expect(registerTarget).not.toHaveBeenCalled();
  });

  it("mounts a view with zoom outside a zoom provider", () => {
    const tabViews = createRegistry<TabViewEntry>();
    tabViews.register(boardView({ zoom: { in: vi.fn(), out: vi.fn(), reset: vi.fn() } }));
    const { container } = render(
      <PluginsContext.Provider value={pluginsContextValue({ tabViews })}>
        <PluginTabView tab={tab()} />
      </PluginsContext.Provider>,
    );
    expect(container.textContent).toBe("the board");
  });

  it("renders nothing without a plugins provider", () => {
    const { container } = render(<PluginTabView tab={tab()} />);
    expect(container.firstChild).toBeNull();
  });
});
