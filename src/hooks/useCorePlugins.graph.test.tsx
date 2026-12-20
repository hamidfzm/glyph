import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { CORE_PLUGINS } from "@/lib/plugins/corePlugins";
import { createPluginHost } from "@/lib/plugins/host";
import { type CorePluginSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { preloadCorePlugins } from "@/test/preloadCorePlugins";
import { useCorePlugins } from "./useCorePlugins";

// The real graph plugin against the real host: a command and a tab view, there
// only while its setting is on.

preloadCorePlugins("graph");

const ALL_OFF = Object.fromEntries(
  Object.keys(DEFAULT_SETTINGS.corePlugins).map((key) => [key, false]),
) as unknown as CorePluginSettings;

function settingsValue(graph: boolean): SettingsContextValue {
  return {
    settings: { ...DEFAULT_SETTINGS, corePlugins: { ...ALL_OFF, graph } },
    updateSettings: vi.fn(),
    resetSettings: vi.fn(),
    flushSettings: async () => true,
    loaded: true,
  };
}

function renderCore(initial: SettingsContextValue) {
  const host = createPluginHost(vi.fn());
  let value = initial;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
  );
  const view = renderHook(() => useCorePlugins(host, vi.fn()), { wrapper });
  const setSettings = (next: SettingsContextValue) => {
    value = next;
    view.rerender();
  };
  const contributions = () => ({
    commands: host.commands.list().map((command) => `${command.pluginId}/${command.id}`),
    tabViews: host.tabViews.list().map((view) => `${view.pluginId}/${view.id}`),
  });
  return { ...view, host, setSettings, contributions };
}

const ON = {
  commands: ["glyph.core.graph/open"],
  tabViews: ["glyph.core.graph/graph"],
};
const OFF = { commands: [], tabViews: [] };

afterEach(() => vi.restoreAllMocks());

describe("graph core plugin lifecycle", () => {
  it("loads none of its code while it is off", async () => {
    const graph = CORE_PLUGINS.find((core) => core.settingsKey === "graph");
    if (!graph) throw new Error("graph core plugin missing");
    const load = vi.spyOn(graph, "load");
    const { result, contributions } = renderCore(settingsValue(false));

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(load).not.toHaveBeenCalled();
    expect(contributions()).toEqual(OFF);
  });

  it("adds its tab view and its command, with the places it shows up, when on", async () => {
    const { host, contributions } = renderCore(settingsValue(true));

    await waitFor(() => expect(contributions()).toEqual(ON));
    expect(host.commands.list()[0]).toMatchObject({
      menu: "view",
      shortcut: "CmdOrCtrl+G",
      when: "workspace",
      actionBar: true,
    });
  });

  it("follows its toggle at runtime, with no restart", async () => {
    const { host, setSettings, contributions } = renderCore(settingsValue(true));
    await waitFor(() => expect(contributions()).toEqual(ON));

    act(() => setSettings(settingsValue(false)));
    expect(contributions()).toEqual(OFF);
    expect(host.listLoaded()).toEqual([]);

    act(() => setSettings(settingsValue(true)));
    await waitFor(() => expect(contributions()).toEqual(ON));
  });
});
