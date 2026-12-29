import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { SidebarLayoutContext } from "@/contexts/SidebarLayoutContext";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { sidebarLayoutValue } from "@/test/fixtures/sidebarLayout";
import { TabsWrapper, tabsContextValue } from "@/test/fixtures/tabsContext";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

const ROOT = "/home/me/notes";

function renderSwitcher(recentWorkspaces: string[], compact = false) {
  const tabs = tabsContextValue();
  const layout = { ...sidebarLayoutValue(), compact, closeCompactPanels: vi.fn() };
  const settings = {
    settings: {
      ...DEFAULT_SETTINGS,
      behavior: { ...DEFAULT_SETTINGS.behavior, recentWorkspaces },
    },
  } as SettingsContextValue;
  render(
    <SettingsContext.Provider value={settings}>
      <SidebarLayoutContext.Provider value={layout}>
        <TabsWrapper value={tabs}>
          <WorkspaceSwitcher workspaceRoot={ROOT} />
        </TabsWrapper>
      </SidebarLayoutContext.Provider>
    </SettingsContext.Provider>,
  );
  return { tabs, layout };
}

const switcher = () => screen.getByRole("button", { name: "notes" });
const itemNames = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

describe("WorkspaceSwitcher", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.dir = "";
  });

  it.each([
    ["left", "ltr", "300px"],
    ["right", "rtl", "380px"],
  ])("lines its menu up with the name's %s edge in %s", (_edge, dir, left) => {
    document.documentElement.dir = dir;
    // Read for the button and for the menu, which is 120 wide.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 300,
      right: 500,
      bottom: 60,
      width: 120,
      height: 90,
    } as DOMRect);
    renderSwitcher(["/work/docs"]);
    fireEvent.click(switcher());
    expect(screen.getByRole("menu").style.left).toBe(left);
    expect(screen.getByRole("menu").style.top).toBe("60px");
  });

  it("lists the other recent workspaces with the folder each is in", () => {
    renderSwitcher(["/work/docs", ROOT, "/home/docs", "/home/یادداشت"]);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.click(switcher());

    expect(screen.getByRole("menu", { name: "Switch workspace" })).toBeInTheDocument();
    expect(itemNames()).toEqual(["docswork", "docshome", "یادداشتhome", "Open Folder"]);
    expect(screen.getByText("یادداشت")).toHaveAttribute("dir", "auto");
    expect(screen.getByText("work", { selector: "bdi" })).toBeInTheDocument();
    // The app's own words follow the interface.
    expect(screen.getByText("Open Folder")).not.toHaveAttribute("dir");
  });

  it("opens a workspace from the keyboard and gives the focus back", async () => {
    const user = userEvent.setup();
    const { tabs } = renderSwitcher(["/work/docs", "/home/docs"]);
    await user.tab();
    expect(switcher()).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    expect(tabs.openWorkspace).toHaveBeenCalledExactlyOnceWith("/home/docs");
    // Which would adopt it here, past the window routing and its grant check.
    expect(tabs.openFolder).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(switcher()).toHaveFocus();
  });

  it("offers the folder dialog, also with no other workspace to list", () => {
    const { tabs } = renderSwitcher([ROOT]);
    fireEvent.click(switcher());
    expect(itemNames()).toEqual(["Open Folder"]);
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem"));
    expect(tabs.openFolder).toHaveBeenCalledExactlyOnceWith();
  });

  it("closes on a second press", async () => {
    const user = userEvent.setup();
    renderSwitcher([]);
    await user.click(switcher());
    expect(switcher()).toHaveAttribute("aria-expanded", "true");
    await user.click(switcher());
    expect(switcher()).toHaveAttribute("aria-expanded", "false");
  });

  it("closes the drawer over a narrow window, which would cover a notice", () => {
    const { layout } = renderSwitcher(["/work/docs"], true);
    fireEvent.click(switcher());
    fireEvent.click(screen.getByRole("menuitem", { name: /^docs/ }));
    expect(layout.closeCompactPanels).toHaveBeenCalledOnce();
  });
});
