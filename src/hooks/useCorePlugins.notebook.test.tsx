import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { contributionKey } from "@/lib/plugins/contributionKey";
import { CORE_PLUGINS } from "@/lib/plugins/corePlugins";
import { documentViews } from "@/lib/plugins/documentViews";
import { registeredExtensions } from "@/lib/plugins/fileTypes";
import { createPluginHost } from "@/lib/plugins/host";
import { type CorePluginSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { preloadCorePlugins } from "@/test/preloadCorePlugins";
import { useCorePlugins } from "./useCorePlugins";

// The real notebook plugin against the real host: a document view, its file
// type, and its stylesheet, there only while its setting is on.

preloadCorePlugins("notebook");

const ALL_OFF = Object.fromEntries(
  Object.keys(DEFAULT_SETTINGS.corePlugins).map((key) => [key, false]),
) as unknown as CorePluginSettings;

function settingsValue(notebook: boolean): SettingsContextValue {
  return {
    settings: { ...DEFAULT_SETTINGS, corePlugins: { ...ALL_OFF, notebook } },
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
    views: documentViews.list().map(contributionKey),
    extensions: registeredExtensions(),
    styles: host.styles.list().length,
  });
  return { ...view, setSettings, contributions };
}

const ON = { views: ["glyph.core.notebook/notebook"], extensions: ["ipynb"], styles: 1 };
const OFF = { views: [], extensions: [], styles: 0 };

function notebookCore() {
  const core = CORE_PLUGINS.find((entry) => entry.settingsKey === "notebook");
  if (!core) throw new Error("notebook core plugin missing");
  return core;
}

afterEach(() => vi.restoreAllMocks());

describe("notebook core plugin lifecycle", () => {
  it("loads none of its code while it is off", async () => {
    const load = vi.spyOn(notebookCore(), "load");
    const { result, contributions } = renderCore(settingsValue(false));

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(load).not.toHaveBeenCalled();
    expect(contributions()).toEqual(OFF);
  });

  it("follows its toggle at runtime, with no restart", async () => {
    const { setSettings, contributions } = renderCore(settingsValue(true));
    await waitFor(() => expect(contributions()).toEqual(ON));

    act(() => setSettings(settingsValue(false)));
    expect(contributions()).toEqual(OFF);

    act(() => setSettings(settingsValue(true)));
    await waitFor(() => expect(contributions()).toEqual(ON));
  });

  it("adds nothing when it is turned off while its code still loads", async () => {
    const core = notebookCore();
    const module = await core.load();
    let land = () => {};
    vi.spyOn(core, "load").mockReturnValue(
      new Promise((resolve) => {
        land = () => resolve(module);
      }),
    );
    const { result, setSettings, contributions } = renderCore(settingsValue(true));
    act(() => setSettings(settingsValue(false)));
    await act(async () => land());

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(contributions()).toEqual(OFF);
  });
});
