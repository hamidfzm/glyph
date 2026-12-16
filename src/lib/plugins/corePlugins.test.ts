import { describe, expect, it, vi } from "vitest";
import { isLazyMarkdownPlugin } from "@/lib/markdown/lazyPlugins";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { migrateLegacySettings } from "@/lib/settingsMigrations";
import { GRAPH_TAB_VIEW } from "@/lib/tabs";
import plugins from "@/locales/en/plugins.json";
import { PLUGIN_API_VERSION, satisfiesApiVersion } from "./apiVersion";
import { pluginBindingId } from "./commandBindings";
import { contributionKey } from "./contributionKey";
import { CORE_PLUGINS, coreInstalledPlugin } from "./corePlugins";
import { createPluginHost } from "./host";

describe("CORE_PLUGINS", () => {
  it("uses the id prefix the backend reserves, one entry per setting", () => {
    for (const core of CORE_PLUGINS) expect(core.id).toMatch(/^glyph\.core\./);
    const keys = CORE_PLUGINS.map((core) => core.settingsKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("describes a bundled, full-trust host entry the version gate accepts", () => {
    const [core] = CORE_PLUGINS;
    const entry = coreInstalledPlugin(core);
    expect(entry).toMatchObject({ id: core.id, sandbox: false, apiVersion: PLUGIN_API_VERSION });
    expect(satisfiesApiVersion(entry.apiVersion)).toBe(true);
  });

  it("leaves no KaTeX stylesheet behind when math is turned off while KaTeX loads", async () => {
    const host = createPluginHost(vi.fn());
    const math = CORE_PLUGINS.find((core) => core.id === "glyph.core.math");
    if (!math) throw new Error("math core plugin missing");
    await host.load(coreInstalledPlugin(math), math.load);
    const [katex] = host.rehypePlugins.list();
    if (!katex || !isLazyMarkdownPlugin(katex)) throw new Error("no lazy KaTeX entry");
    expect(host.styles.list()).toHaveLength(1);

    const loading = katex.load();
    host.unload(math.id);
    await loading;
    expect(host.styles.list()).toEqual([]);
  });

  it("hands a core plugin the permissions the list grants it, and no others", () => {
    const granted = (id: string) => {
      const core = CORE_PLUGINS.find((entry) => entry.id === id);
      if (!core) throw new Error(`${id} core plugin missing`);
      return coreInstalledPlugin(core).permissions;
    };
    expect(granted("glyph.core.tags")).toEqual(["workspace:read"]);
    expect(granted("glyph.core.backlinks")).toEqual(["workspace:read"]);
    expect(granted("glyph.core.daily-notes")).toEqual(["workspace:read", "workspace:write"]);
    expect(granted("glyph.core.d2")).toBeUndefined();
  });

  it("is on by default, with a Settings name and description for every plugin", () => {
    for (const core of CORE_PLUGINS) {
      expect(DEFAULT_SETTINGS.corePlugins[core.settingsKey], core.id).toBe(true);
      expect(Object.keys(plugins.core[core.settingsKey]).sort(), core.id).toEqual([
        "description",
        "name",
      ]);
    }
  });

  // Both strings were written by builds where the graph was part of the app.
  it("keeps a saved graph tab and a remapped Open Graph shortcut on the graph plugin", async () => {
    const host = createPluginHost(vi.fn());
    const graph = CORE_PLUGINS.find((core) => core.id === "glyph.core.graph");
    if (!graph) throw new Error("graph core plugin missing");
    await host.load(coreInstalledPlugin(graph), graph.load);

    expect(host.tabViews.list().map(contributionKey)).toEqual([GRAPH_TAB_VIEW]);
    const [open] = host.commands.list();
    const migrated = migrateLegacySettings({
      keybindings: { overrides: { "open-graph": "Alt+G" } },
    });
    expect(migrated.keybindings).toEqual({ overrides: { [pluginBindingId(open)]: "Alt+G" } });
    host.unloadAll();
  });

  it("imports a module the host can activate", async () => {
    for (const core of CORE_PLUGINS) {
      const module = await core.load();
      expect(typeof module.default.activate).toBe("function");
    }
  });
});
