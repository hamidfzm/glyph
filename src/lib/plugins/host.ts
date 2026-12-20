import { registerDictionarySource } from "@/lib/spellcheck/dictionarySources";
import { PLUGIN_API_COMPAT_FLOOR, PLUGIN_API_VERSION, satisfiesApiVersion } from "./apiVersion";
import { createAssetsApi } from "./assetsApi";
import { colorSchemeEntry } from "./colorSchemes";
import { DisposerBag } from "./disposer";
import { registerFileType } from "./fileTypes";
import { importPluginModule, type ModuleImporter } from "./loader";
import { buildPluginContext, type ContextRegistries, tracked } from "./pluginContext";
import { cssReachesOutside, mayRegisterTranslations } from "./pluginNamespace";
import { createRegistry, type Registry } from "./registry";
import { type SandboxHostApi, startSandbox, type WorkerSpawner } from "./sandbox/sandbox";
import type {
  ColorSchemeEntry,
  CommandEntry,
  ExporterEntry,
  FencedRendererContribution,
  FileTreeFilter,
  GlyphPluginContext,
  InstalledPlugin,
  MarkdownPlugin,
  PluginModule,
  RehypeContribution,
  SettingsPanelContribution,
  SidebarPanelEntry,
  SiteThemeContribution,
  StatusBarItemContribution,
  StyleContribution,
  TabViewEntry,
  WorkspaceSettingsPanelEntry,
} from "./types";
import { createWorkspaceApi } from "./workspaceApi";

/**
 * Persistence for per-plugin settings, injected so the host stays decoupled
 * from the Tauri store (and testable with plain objects).
 */
export interface PluginSettingsBackend {
  load(pluginId: string): Promise<Record<string, unknown>>;
  save(pluginId: string, key: string, value: unknown): void;
}

const noopSettingsBackend: PluginSettingsBackend = {
  load: () => Promise.resolve({}),
  save: () => {},
};

export interface LoadedPluginInfo {
  id: string;
  name: string;
  version: string;
  description?: string;
}

export interface PluginHost {
  /** Commands contributed by loaded plugins (palette section "Commands", and the View menu). */
  readonly commands: Registry<CommandEntry>;
  /** Status bar items contributed by loaded plugins. */
  readonly statusBarItems: Registry<StatusBarItemContribution>;
  /** Remark plugins contributed by loaded plugins. */
  readonly remarkPlugins: Registry<MarkdownPlugin>;
  /** Rehype plugins contributed by loaded plugins. */
  readonly rehypePlugins: Registry<RehypeContribution>;
  /** Fenced code-block renderers contributed by loaded plugins. */
  readonly fencedRenderers: Registry<FencedRendererContribution>;
  /** Titled sidebar sections contributed by loaded plugins. */
  readonly sidebarPanels: Registry<SidebarPanelEntry>;
  /** File lists plugins show in place of the file tree; the newest wins. */
  readonly fileTreeFilters: Registry<FileTreeFilter>;
  /** Views plugins open in a tab of their own. */
  readonly tabViews: Registry<TabViewEntry>;
  /** Per-plugin settings UIs, shown under each row in the Settings Plugins tab. */
  readonly settingsPanels: Registry<SettingsPanelContribution>;
  /** Tabs plugins add to Workspace Settings. */
  readonly workspaceSettingsPanels: Registry<WorkspaceSettingsPanelEntry>;
  /** Stylesheets contributed by loaded plugins, injected after app styles. */
  readonly styles: Registry<StyleContribution>;
  /** Color schemes contributed by loaded plugins, for the Appearance picker. */
  readonly colorSchemes: Registry<ColorSchemeEntry>;
  /** Export formats contributed by loaded plugins. */
  readonly exporters: Registry<ExporterEntry>;
  /** Website-export themes contributed by loaded plugins. */
  readonly siteThemes: Registry<SiteThemeContribution>;
  /**
   * Import and activate an installed plugin. Re-loading an already-loaded id
   * unloads the previous instance first. Resolves `false` when a newer load or
   * an unload superseded this one and it rolled itself back. Throws on
   * apiVersion mismatch, a bad entry module, or an `activate` that throws.
   */
  load(plugin: InstalledPlugin, importer?: ModuleImporter): Promise<boolean>;
  /** Tear down one plugin: run its disposers, then its `deactivate`. */
  unload(id: string): void;
  /** Tear down every loaded plugin (app shutdown / provider unmount). */
  unloadAll(): void;
  /** Load these plugins again if they are loaded, so they read settings a
   *  settings sync rewrote. A plugin that fails to come back is reported. */
  reload(ids: readonly string[]): Promise<void>;
  listLoaded(): LoadedPluginInfo[];
}

interface LoadedPlugin {
  info: LoadedPluginInfo;
  module: PluginModule;
  bag: DisposerBag;
  /** What it was loaded from, for a reload. */
  source: InstalledPlugin;
  importer?: ModuleImporter;
  /** The load generation that committed it. */
  generation: number | undefined;
}

/**
 * Owns the contribution registries and the plugin lifecycle. Each loaded
 * plugin gets a context whose `register*` calls are routed through its own
 * {@link DisposerBag}, so unloading a plugin removes exactly its
 * contributions and nothing else.
 */
export function createPluginHost(
  notify: (message: string) => void,
  // i18n registration is injected so the host stays decoupled (and testable
  // without i18next). Defaults to a no-op. Translations persist past unload,
  // which is harmless (just unused strings in memory).
  registerTranslations: GlyphPluginContext["registerTranslations"] = () => {},
  // Where the opened workspace lives right now; null when none is open. The
  // provider keeps this current so ctx.workspace stays scoped correctly.
  getWorkspaceRoot: () => string | null = () => null,
  settingsBackend: PluginSettingsBackend = noopSettingsBackend,
  // How sandboxed plugins spawn their worker; injectable because jsdom runs
  // no frame. Defaults to a real Worker in a sandboxed frame (sandbox/frame.ts).
  workerSpawner?: WorkerSpawner,
): PluginHost {
  const commands = createRegistry<CommandEntry>();
  const statusBarItems = createRegistry<StatusBarItemContribution>();
  const remarkPlugins = createRegistry<MarkdownPlugin>();
  const rehypePlugins = createRegistry<RehypeContribution>();
  const fencedRenderers = createRegistry<FencedRendererContribution>();
  const sidebarPanels = createRegistry<SidebarPanelEntry>();
  const fileTreeFilters = createRegistry<FileTreeFilter>();
  const tabViews = createRegistry<TabViewEntry>();
  const settingsPanels = createRegistry<SettingsPanelContribution>();
  const workspaceSettingsPanels = createRegistry<WorkspaceSettingsPanelEntry>();
  const styles = createRegistry<StyleContribution>();
  const colorSchemes = createRegistry<ColorSchemeEntry>();
  const exporters = createRegistry<ExporterEntry>();
  const siteThemes = createRegistry<SiteThemeContribution>();
  const loaded = new Map<string, LoadedPlugin>();
  const registries: ContextRegistries = {
    commands,
    statusBarItems,
    remarkPlugins,
    rehypePlugins,
    fencedRenderers,
    sidebarPanels,
    fileTreeFilters,
    tabViews,
    settingsPanels,
    workspaceSettingsPanels,
    styles,
    colorSchemes,
    exporters,
    siteThemes,
  };

  const deactivate = (id: string, module: PluginModule) => {
    try {
      module.deactivate?.();
    } catch (err) {
      console.error(`Plugin ${id} threw in deactivate():`, err);
    }
  };

  const teardown = (id: string) => {
    const plugin = loaded.get(id);
    if (!plugin) return;
    loaded.delete(id);
    plugin.bag.dispose();
    deactivate(id, plugin.module);
  };

  // Guards against overlapping load() calls for the same id (rapid re-enable
  // or double-clicked update) and against loads that resolve after teardown:
  // only the newest generation commits; anything stale rolls itself back.
  // unload and unloadAll bump generations instead of latching a closed flag,
  // so a disable during an in-flight enable wins, and a StrictMode remount
  // (same host instance) can still load plugins afterwards.
  const loadGeneration = new Map<string, number>();
  // Activations still in flight, by their bag. invalidate disposes them at
  // once: an activate that never settles would otherwise keep what it
  // registered, and a sandboxed one its worker.
  const activating = new Map<DisposerBag, string>();
  const invalidate = (id: string) => {
    loadGeneration.set(id, (loadGeneration.get(id) ?? 0) + 1);
    for (const [bag, owner] of activating) {
      if (owner === id) bag.dispose();
    }
  };

  const unload = (id: string) => {
    invalidate(id);
    teardown(id);
  };

  // Translations land in i18next's live bundles, where a key overwrites the
  // app's own: a plugin may fill any namespace but the app's and another
  // plugin's reserved one.
  const translationsFor =
    (pluginId: string): GlyphPluginContext["registerTranslations"] =>
    (lng, ns, resources) => {
      if (!mayRegisterTranslations(pluginId, lng, ns)) {
        console.error(
          `Plugin ${pluginId} may not register translations for "${lng}" under "${ns}"`,
        );
        return;
      }
      registerTranslations(lng, ns, resources);
    };

  const activateTrusted = async (
    plugin: InstalledPlugin,
    importer: ModuleImporter | undefined,
    bag: DisposerBag,
  ): Promise<PluginModule> => {
    const [module, settings] = await Promise.all([
      importPluginModule(plugin.mainSource, importer),
      settingsBackend.load(plugin.id),
    ]);
    try {
      await module.activate(
        buildPluginContext({
          registries,
          bag,
          plugin,
          settings,
          notify,
          registerTranslations: translationsFor(plugin.id),
          getWorkspaceRoot,
          settingsBackend,
        }),
      );
    } catch (err) {
      bag.dispose(); // roll back anything registered before the throw
      throw err;
    }
    return module;
  };

  /** Resolves undefined when the load went stale before the worker activated. */
  const activateSandboxed = async (
    plugin: InstalledPlugin,
    bag: DisposerBag,
  ): Promise<PluginModule | undefined> => {
    const settings = await settingsBackend.load(plugin.id);
    if (bag.isDisposed) return undefined; // stale already: spawn no worker
    const workspace = createWorkspaceApi(getWorkspaceRoot, plugin.permissions ?? [], plugin.id);
    const api: SandboxHostApi = {
      registerCommand(command) {
        tracked(commands.register, bag)({ ...command, pluginId: plugin.id });
      },
      addStyles(css) {
        // The worker's fetch is fenced; a stylesheet that makes requests
        // would be a way around it.
        if (cssReachesOutside(css)) {
          console.error(`Plugin ${plugin.id} styles were dropped: they reference URLs`);
          return;
        }
        tracked(styles.register, bag)({ css });
      },
      addColorScheme(scheme) {
        const entry = colorSchemeEntry(plugin.id, scheme);
        if (cssReachesOutside(entry.css)) {
          console.error(`Plugin ${plugin.id} color scheme was dropped: it references URLs`);
          return;
        }
        tracked(colorSchemes.register, bag)(entry);
      },
      registerExporter(exporter) {
        tracked(exporters.register, bag)({ ...exporter, pluginId: plugin.id });
      },
      registerSiteTheme: tracked(siteThemes.register, bag),
      registerFileType: tracked(registerFileType, bag),
      registerDictionary: tracked(registerDictionarySource, bag),
      notify,
      registerTranslations: translationsFor(plugin.id),
      settingsSet(key, value) {
        settings[key] = value;
        settingsBackend.save(plugin.id, key, value);
      },
      workspaceRead: workspace.readFile,
      workspaceList: workspace.listFiles,
      assetRead: createAssetsApi(plugin.id).readBinary,
    };
    const activation = new AbortController();
    bag.add(() => activation.abort());
    try {
      bag.add(await startSandbox(plugin, settings, api, workerSpawner, activation.signal));
    } catch (err) {
      if (bag.isDisposed) return undefined; // went stale, which stopped the worker
      bag.dispose(); // roll back anything the worker registered before it failed
      throw err;
    }
    return { activate: () => {} };
  };

  const host: PluginHost = {
    commands,
    statusBarItems,
    remarkPlugins,
    rehypePlugins,
    fencedRenderers,
    sidebarPanels,
    fileTreeFilters,
    tabViews,
    settingsPanels,
    workspaceSettingsPanels,
    styles,
    colorSchemes,
    exporters,
    siteThemes,
    async load(plugin, importer) {
      if (!satisfiesApiVersion(plugin.apiVersion)) {
        throw new Error(
          `${plugin.name} requires plugin API ${plugin.apiVersion}, but this Glyph accepts ${PLUGIN_API_COMPAT_FLOOR} through ${PLUGIN_API_VERSION}`,
        );
      }
      invalidate(plugin.id);
      const generation = loadGeneration.get(plugin.id);
      const bag = new DisposerBag();
      activating.set(bag, plugin.id);
      try {
        const module = plugin.sandbox
          ? await activateSandboxed(plugin, bag)
          : await activateTrusted(plugin, importer, bag);
        if (!module) return false;
        // Superseded by a newer load, or the host has been torn down: undo this
        // activation instead of committing a leaked instance.
        if (loadGeneration.get(plugin.id) !== generation) {
          bag.dispose();
          deactivate(plugin.id, module);
          return false;
        }
        // The previous instance stays live while the new one downloads and
        // activates; swap only at commit time.
        teardown(plugin.id);
        loaded.set(plugin.id, {
          info: {
            id: plugin.id,
            name: plugin.name,
            version: plugin.version,
            description: plugin.description,
          },
          module,
          bag,
          source: plugin,
          importer,
          generation,
        });
        return true;
      } finally {
        activating.delete(bag);
      }
    },
    unload,
    unloadAll() {
      // Invalidate in-flight loads too, not just committed instances.
      for (const id of loadGeneration.keys()) invalidate(id);
      for (const id of [...loaded.keys()]) teardown(id);
    },
    listLoaded() {
      return [...loaded.values()].map((p) => p.info);
    },
    async reload(ids) {
      for (const id of ids) {
        const current = loaded.get(id);
        // A newer load in flight (an update, an enable) reads the settings
        // itself; reloading the committed instance would cancel it.
        if (!current || loadGeneration.get(id) !== current.generation) continue;
        try {
          await host.load(current.source, current.importer);
        } catch (err) {
          console.error(`Plugin ${id} failed to reload:`, err);
        }
      }
    },
  };
  return host;
}
