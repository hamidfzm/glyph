import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PluginsContext } from "@/contexts/PluginsContext";
import { createRegistry } from "@/lib/plugins/registry";
import type { SidebarPanelEntry } from "@/lib/plugins/types";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { Wrapper } from "@/test/fixtures/sidebar";
import { OutlinePanel } from "./OutlinePanel";

function renderPanel() {
  const sidebarPanels = createRegistry<SidebarPanelEntry>();
  sidebarPanels.register({
    pluginId: "com.x.todo",
    id: "todo",
    title: "TODOs",
    mount: (el) => {
      el.innerHTML = '<p>3 open</p><input aria-label="New task" />';
    },
  });
  render(
    <Wrapper opts={{}}>
      <PluginsContext.Provider value={pluginsContextValue({ sidebarPanels })}>
        <OutlinePanel headerSide="right" />
      </PluginsContext.Provider>
    </Wrapper>,
  );
}

function rightClick(target: Element) {
  const event = createEvent.contextMenu(target, { clientX: 10, clientY: 20 });
  fireEvent(target, event);
  return event;
}

describe("OutlinePanel", () => {
  it("opens the heading menu on its rows", () => {
    renderPanel();
    expect(rightClick(screen.getByRole("button", { name: "Introduction" })).defaultPrevented).toBe(
      true,
    );
    expect(screen.getByRole("menuitem", { name: "Copy link to heading" })).toBeInTheDocument();
  });

  it("leaves a right-click in a plugin panel, its text, and its fields alone", () => {
    renderPanel();
    const targets = [
      screen.getByRole("heading", { name: "TODOs" }),
      screen.getByText("3 open"),
      screen.getByRole("textbox", { name: "New task" }),
    ];
    for (const target of targets) {
      expect(rightClick(target).defaultPrevented).toBe(false);
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    }
  });
});
