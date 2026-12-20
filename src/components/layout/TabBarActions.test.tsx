import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PluginsContext } from "@/contexts/PluginsContext";
import { TabsContext, type TabsContextValue } from "@/contexts/TabsContext";
import { createRegistry } from "@/lib/plugins/registry";
import type { CommandEntry } from "@/lib/plugins/types";
import type { Workspace } from "@/lib/tabs";
import { pluginsContextValue } from "@/test/fixtures/pluginsContext";
import { TabBarActions } from "./TabBarActions";

const WORKSPACE: Workspace = { root: "/vault", expanded: new Set(), nodes: new Map() };
const ICON = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>';

function command(overrides: Partial<CommandEntry> = {}): CommandEntry {
  return {
    pluginId: "notes",
    id: "open",
    title: "Open Board",
    run: vi.fn(),
    icon: ICON,
    actionBar: true,
    ...overrides,
  };
}

function renderActions(
  opts: {
    workspace?: TabsContextValue["workspace"];
    commands?: CommandEntry[];
    onOpenPalette?: () => void;
  } = {},
) {
  const tabs = {
    workspace: opts.workspace === undefined ? WORKSPACE : opts.workspace,
  } as unknown as TabsContextValue;
  const commands = createRegistry<CommandEntry>();
  for (const entry of opts.commands ?? []) commands.register(entry);
  render(
    <PluginsContext.Provider value={pluginsContextValue({ commands })}>
      <TabsContext.Provider value={tabs}>
        <TabBarActions onOpenPalette={opts.onOpenPalette ?? vi.fn()} />
      </TabsContext.Provider>
    </PluginsContext.Provider>,
  );
  return { commands };
}

describe("TabBarActions", () => {
  it("opens the command palette when its button is pressed", () => {
    const onOpenPalette = vi.fn();
    renderActions({ onOpenPalette });

    fireEvent.click(screen.getByRole("button", { name: "Command palette" }));
    expect(onOpenPalette).toHaveBeenCalledTimes(1);
  });

  it("shows only the palette button without a plugins provider", () => {
    const tabs = { workspace: WORKSPACE } as unknown as TabsContextValue;
    render(
      <TabsContext.Provider value={tabs}>
        <TabBarActions onOpenPalette={vi.fn()} />
      </TabsContext.Provider>,
    );
    expect(
      screen.getAllByRole("button").map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Command palette"]);
  });

  it("runs a plugin command from its action bar button, drawn with its icon", () => {
    const run = vi.fn();
    renderActions({ commands: [command({ run })] });

    const button = screen.getByRole("button", { name: "Open Board" });
    expect(button.querySelector("[data-plugin-icon]")).not.toBeNull();
    fireEvent.click(button);
    expect(run).toHaveBeenCalledExactlyOnceWith();
  });

  it("gives no button to a command that did not ask for the action bar", () => {
    renderActions({ commands: [command({ actionBar: undefined })] });
    expect(screen.queryByRole("button", { name: "Open Board" })).toBeNull();
  });

  it("hides a workspace command's button without a workspace", () => {
    renderActions({ workspace: null, commands: [command({ when: "workspace" })] });

    expect(screen.queryByRole("button", { name: "Open Board" })).toBeNull();
    expect(screen.getByRole("button", { name: "Command palette" })).toBeTruthy();
  });

  it("keeps a button apart for each plugin's command of the same id", () => {
    renderActions({
      commands: [command(), command({ pluginId: "slides", title: "Start Slides" })],
    });
    expect(screen.getByRole("button", { name: "Open Board" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start Slides" })).toBeTruthy();
  });

  it("drops the button when the plugin unregisters its command", () => {
    const { commands } = renderActions();
    let dispose = () => {};
    act(() => {
      dispose = commands.register(command());
    });
    expect(screen.getByRole("button", { name: "Open Board" })).toBeTruthy();

    act(() => dispose());
    expect(screen.queryByRole("button", { name: "Open Board" })).toBeNull();
  });
});
