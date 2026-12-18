import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodeBlockComponent } from "@/components/markdown/CodeBlockComponent";
import { CorePluginsSection } from "@/components/plugins/CorePluginsSection";
import { PluginsContext, type PluginsContextValue } from "@/contexts/PluginsContext";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { i18n } from "@/lib/i18n";
import { CORE_PLUGINS } from "@/lib/plugins/corePlugins";
import { createPluginHost } from "@/lib/plugins/host";
import type { GlyphPluginContext } from "@/lib/plugins/types";
import { type CorePluginSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { preloadCorePlugins } from "@/test/preloadCorePlugins";
import { captureResizeObserver, stubEverythingInView } from "@/test/scrollMetrics";
import { useCorePlugins } from "./useCorePlugins";

// The real maps plugin against the real host: two maps in a document and the
// switch in Settings, with whatever the user stored for the basemap.

preloadCorePlugins("maps");

const ALL_OFF = Object.fromEntries(
  Object.keys(DEFAULT_SETTINGS.corePlugins).map((key) => [key, false]),
) as unknown as CorePluginSettings;

function settingsValue(maps: boolean): SettingsContextValue {
  return {
    settings: { ...DEFAULT_SETTINGS, corePlugins: { ...ALL_OFF, maps } },
    updateSettings: vi.fn(),
    resetSettings: vi.fn(),
    flushSettings: async () => true,
    loaded: true,
  };
}

type PluginHostTranslations = GlyphPluginContext["registerTranslations"];

const POINT = '{"type":"Point","coordinates":[13.4,52.5]}';
const TOPOLOGY = JSON.stringify({
  type: "Topology",
  objects: { region: { type: "Polygon", arcs: [[0]] } },
  arcs: [
    [
      [8, 49],
      [9, 49],
      [9, 50],
      [8, 49],
    ],
  ],
});
const SWITCH = /Show an OpenStreetMap background/;

let fireResize: () => void;

/** A document with a geojson and a topojson block, beside the Plugins settings. */
async function openDocument(stored: Record<string, unknown>) {
  const save = vi.fn();
  const registerTranslations: PluginHostTranslations = (locale, namespace, resources) => {
    i18n.addResourceBundle(locale, namespace, resources, true, true);
  };
  const host = createPluginHost(vi.fn(), registerTranslations, undefined, {
    load: async () => stored,
    save,
  });
  let value = settingsValue(true);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SettingsContext.Provider value={value}>
      <PluginsContext.Provider value={host as unknown as PluginsContextValue}>
        {children}
      </PluginsContext.Provider>
    </SettingsContext.Provider>
  );
  const core = renderHook(() => useCorePlugins(host, vi.fn()), { wrapper });
  await waitFor(() => expect(core.result.current.ready).toBe(true));
  const view = render(
    <>
      <CorePluginsSection />
      <CodeBlockComponent>
        <code className="language-geojson">{POINT}</code>
      </CodeBlockComponent>
      <CodeBlockComponent>
        <code className="language-topojson">{TOPOLOGY}</code>
      </CodeBlockComponent>
    </>,
    { wrapper },
  );
  await waitFor(() =>
    expect(view.container.querySelectorAll('[aria-busy="false"] .glyph-map')).toHaveLength(2),
  );
  fireResize();
  const turnPlugin = (on: boolean) => {
    value = settingsValue(on);
    core.rerender();
    view.rerender(
      <CodeBlockComponent>
        <code className="language-geojson">{POINT}</code>
      </CodeBlockComponent>,
    );
  };
  return { host, save, turnPlugin, container: view.container };
}

/** How many tiles each map on screen holds. */
function tilesPerMap(container: HTMLElement): number[] {
  return Array.from(
    container.querySelectorAll(".glyph-map"),
    (map) => map.querySelectorAll("img.leaflet-tile").length,
  );
}

beforeEach(() => {
  fireResize = captureResizeObserver();
  stubEverythingInView();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("maps core plugin in a document", () => {
  it("loads none of its code while it is off", async () => {
    const maps = CORE_PLUGINS.find((core) => core.settingsKey === "maps");
    if (!maps) throw new Error("maps core plugin missing");
    const load = vi.spyOn(maps, "load");
    const host = createPluginHost(vi.fn());
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SettingsContext.Provider value={settingsValue(false)}>{children}</SettingsContext.Provider>
    );
    const { result } = renderHook(() => useCorePlugins(host, vi.fn()), { wrapper });

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(load).not.toHaveBeenCalled();
    expect(host.fencedRenderers.list()).toEqual([]);
  });

  it("draws every map without a tile when nothing is stored, the switch off", async () => {
    const { container } = await openDocument({});
    expect(tilesPerMap(container)).toEqual([0, 0]);
    const drawn = Array.from(container.querySelectorAll(".glyph-map-live path"), (path) =>
      path.getAttribute("class"),
    );
    // The point of the geojson block, then the area of the topojson one.
    expect(drawn).toHaveLength(2);
    expect(container.querySelectorAll(".glyph-map-still path.glyph-map-area")).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: SWITCH })).not.toBeChecked();
  });

  it("turns the tiles of every map on screen on and off from Settings, and saves the choice", async () => {
    const { container, save } = await openDocument({});

    fireEvent.click(screen.getByRole("checkbox", { name: SWITCH }));
    for (const count of tilesPerMap(container)) expect(count).toBeGreaterThan(0);
    expect(save).toHaveBeenLastCalledWith("glyph.core.maps", "basemap", true);

    fireEvent.click(screen.getByRole("checkbox", { name: SWITCH }));
    expect(tilesPerMap(container)).toEqual([0, 0]);
    expect(save).toHaveBeenLastCalledWith("glyph.core.maps", "basemap", false);
  });

  it("opens with tiles and the switch on when the user stored it on", async () => {
    const { container } = await openDocument({ basemap: true });
    for (const count of tilesPerMap(container)) expect(count).toBeGreaterThan(0);
    expect(screen.getByRole("checkbox", { name: SWITCH })).toBeChecked();
  });

  it("shows the source, with no tile left, once the plugin is turned off, and the map again once it is back on", async () => {
    const { container, host, turnPlugin } = await openDocument({ basemap: true });

    act(() => turnPlugin(false));
    expect(host.listLoaded()).toEqual([]);
    expect(container.querySelector(".glyph-map, img")).toBeNull();
    expect(container.querySelector("pre code")?.textContent).toBe(POINT);

    act(() => turnPlugin(true));
    await waitFor(() =>
      expect(container.querySelectorAll('[aria-busy="false"] .glyph-map')).toHaveLength(1),
    );
    fireResize();
    expect(tilesPerMap(container)[0]).toBeGreaterThan(0);
  });
});
