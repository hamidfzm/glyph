import { i18n } from "@/lib/i18n";
import { registerDictionarySource } from "@/lib/spellcheck/dictionarySources";
import { registerSpellcheckEngine } from "@/lib/spellcheck/spellcheckEngines";
import { PLUGIN_API_VERSION } from "./apiVersion";
import { onPluginAppStateChange, pluginAppState } from "./appState";
import { createAssetsApi } from "./assetsApi";
import { colorSchemeEntry } from "./colorSchemes";
import { checkedContextMenu, showContextMenu } from "./contextMenus";
import { contributionKey } from "./contributionKey";
import type { Disposer, DisposerBag } from "./disposer";
import { documentImageUrl } from "./documentImages";
import { registerDocumentView } from "./documentViews";
import { registerFileType } from "./fileTypes";
import type { PluginSettingsBackend } from "./host";
import { mountMarkdown } from "./markdownMounts";
import { createNavigationApi } from "./navigationApi";
import { showOverlay } from "./overlays";
import type { Registry } from "./registry";
import { prepareRenderedHtml } from "./renderedHtml";
import { staticRenderers } from "./staticRenderers";
import { findTabView, openPluginTabView } from "./tabViews";
import type {
  ColorSchemeEntry,
  CommandEntry,
  ExporterEntry,
  FencedRendererContribution,
  FileTreeFilter,
  GlyphPluginContext,
  InstalledPlugin,
  MarkdownPlugin,
  RehypeContribution,
  SettingsPanelContribution,
  SidebarPanelContribution,
  SidebarPanelEntry,
  SiteThemeContribution,
  StatusBarItemContribution,
  StyleContribution,
  TabViewContribution,
  TabViewEntry,
  WorkspaceSettingsPanelEntry,
} from "./types";
import { createVaultApi } from "./vaultApi";
import { createWorkspaceApi } from "./workspaceApi";
import { resolveWorkspacePath } from "./workspacePath";

/** The contribution registries a plugin context writes into. */
export interface ContextRegistries {
  commands: Registry<CommandEntry>;
  statusBarItems: Registry<StatusBarItemContribution>;
  remarkPlugins: Registry<MarkdownPlugin>;
  rehypePlugins: Registry<RehypeContribution>;
  fencedRenderers: Registry<FencedRendererContribution>;
  sidebarPanels: Registry<SidebarPanelEntry>;
  fileTreeFilters: Registry<FileTreeFilter>;
  tabViews: Registry<TabViewEntry>;
  settingsPanels: Registry<SettingsPanelContribution>;
  workspaceSettingsPanels: Registry<WorkspaceSettingsPanelEntry>;
  styles: Registry<StyleContribution>;
  colorSchemes: Registry<ColorSchemeEntry>;
  exporters: Registry<ExporterEntry>;
  siteThemes: Registry<SiteThemeContribution>;
}

interface BuildContextOptions {
  registries: ContextRegistries;
  /** The plugin's own disposer bag; every registration is routed through it. */
  bag: DisposerBag;
  plugin: InstalledPlugin;
  settings: Record<string, unknown>;
  notify: (message: string) => void;
  registerTranslations: GlyphPluginContext["registerTranslations"];
  getWorkspaceRoot: () => string | null;
  settingsBackend: PluginSettingsBackend;
}

/** Route a registration through the plugin's own DisposerBag so unload removes
 *  exactly its contributions. Disposing early also leaves the bag: a plugin
 *  that subscribes on every mount would otherwise pin each closure until unload. */
export const tracked =
  <T>(register: (entry: T) => Disposer, bag: DisposerBag) =>
  (entry: T): Disposer => {
    const dispose = register(entry);
    bag.add(dispose);
    return () => {
      dispose();
      bag.delete(dispose);
    };
  };

/**
 * The Files panel renders a filter as given and opens the file a user clicks,
 * so a malformed one is refused here, and its paths are confined to the
 * workspace the way `navigation.openFile` confines its own.
 */
function checkedFileTreeFilter(filter: FileTreeFilter, root: string | null): FileTreeFilter {
  const { label, paths, onClear } = filter ?? {};
  const hasPaths = Array.isArray(paths) && paths.every((path) => typeof path === "string");
  if (typeof label !== "string" || !hasPaths || typeof onClear !== "function") {
    throw new Error("a file tree filter needs a label, a list of paths, and an onClear function");
  }
  if (!root) throw new Error("no workspace is open");
  const confined = paths.map((path) => {
    const resolved = resolveWorkspacePath(root, path);
    if (!resolved) throw new Error(`path is outside the workspace: ${path}`);
    return resolved;
  });
  return { label, paths: confined, onClear };
}

function isHeight(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** A frame the divider cannot work with (`NaN`, a negative height) is refused. */
function checkedSidebarPanel(panel: SidebarPanelContribution): SidebarPanelContribution {
  const frame = panel.frame;
  if (frame === undefined) return panel;
  const hasNaturalMax = frame.naturalMax === undefined || isHeight(frame.naturalMax);
  if (!isHeight(frame.min) || !hasNaturalMax) {
    throw new Error("a sidebar panel frame needs finite, non-negative heights");
  }
  return panel;
}

/** The tab bar calls `title` and draws `icon`, and the tab mounts the view, so each is checked here. */
function checkedTabView(view: TabViewContribution): TabViewContribution {
  const { id, title, mount, icon } = view ?? {};
  if (typeof id !== "string" || typeof title !== "function" || typeof mount !== "function") {
    throw new Error("a tab view needs an id, a title function, and a mount function");
  }
  if (icon !== undefined && typeof icon !== "string") {
    throw new Error("a tab view's icon is SVG markup in a string");
  }
  return view;
}

function subscribeToLanguage(listener: () => void): Disposer {
  const handleLanguageChanged = () => listener();
  i18n.on("languageChanged", handleLanguageChanged);
  return () => i18n.off("languageChanged", handleLanguageChanged);
}

/** The `ctx` object handed to a plugin's `activate()`. */
export function buildPluginContext({
  registries,
  bag,
  plugin,
  settings,
  notify,
  registerTranslations,
  getWorkspaceRoot,
  settingsBackend,
}: BuildContextOptions): GlyphPluginContext {
  const {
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
  } = registries;
  const permissions = plugin.permissions ?? [];
  const workspace = createWorkspaceApi(getWorkspaceRoot, permissions, plugin.id);
  const vault = createVaultApi(getWorkspaceRoot, permissions);
  return {
    apiVersion: PLUGIN_API_VERSION,
    commands: {
      register(command) {
        return tracked(commands.register, bag)({ ...command, pluginId: plugin.id });
      },
    },
    ui: {
      addStatusBarItem: tracked(statusBarItems.register, bag),
      addSidebarPanel(panel) {
        const entry = { ...checkedSidebarPanel(panel), pluginId: plugin.id };
        return tracked(sidebarPanels.register, bag)(entry);
      },
      filterFileTree(filter) {
        const checked = checkedFileTreeFilter(filter, getWorkspaceRoot());
        return tracked(fileTreeFilters.register, bag)(checked);
      },
      registerTabView(view) {
        return tracked(tabViews.register, bag)({ ...checkedTabView(view), pluginId: plugin.id });
      },
      openTab(viewId) {
        const key = contributionKey({ pluginId: plugin.id, id: viewId });
        if (!findTabView(tabViews.list(), key)) {
          throw new Error(`no tab view is registered as ${viewId}`);
        }
        openPluginTabView(key);
      },
      addSettingsPanel(panel) {
        return tracked(settingsPanels.register, bag)({ ...panel, pluginId: plugin.id });
      },
      addWorkspaceSettingsPanel(panel) {
        const entry = { ...panel, pluginId: plugin.id };
        return tracked(workspaceSettingsPanels.register, bag)(entry);
      },
      addColorScheme(scheme) {
        return tracked(colorSchemes.register, bag)(colorSchemeEntry(plugin.id, scheme));
      },
      addStyles(css) {
        return tracked(styles.register, bag)({ css });
      },
      onThemeChange: tracked((listener) => onPluginAppStateChange("theme", listener), bag),
      openOverlay(overlay) {
        // Closed from Escape as often as from the disposer, so it leaves the
        // bag either way rather than piling up across slide shows.
        const close = () => {
          removeOverlay();
          bag.delete(close);
        };
        const removeOverlay = showOverlay({ ...overlay, close });
        bag.add(close);
        return close;
      },
      showContextMenu(menu) {
        const checked = checkedContextMenu(menu);
        // As for an overlay: the user closes it as often as the disposer does.
        const close = () => {
          removeMenu();
          bag.delete(close);
        };
        const removeMenu = showContextMenu({ ...checked, close });
        bag.add(close);
        return close;
      },
    },
    markdown: {
      registerRemarkPlugin: tracked(remarkPlugins.register, bag),
      registerRehypePlugin: tracked(rehypePlugins.register, bag),
      registerFencedRenderer(language, render, options) {
        const disposeRenderer = tracked(fencedRenderers.register, bag)({ language, render });
        const renderStatic = options?.renderStatic;
        if (!renderStatic) return disposeRenderer;
        const disposeStatic = tracked(staticRenderers.register, bag)({ language, renderStatic });
        return () => {
          disposeRenderer();
          disposeStatic();
        };
      },
      mount: (el, markdown, options) =>
        tracked(
          mountMarkdown,
          bag,
        )({
          el,
          markdown,
          filePath: options?.filePath,
          onTaskToggle: options?.onTaskToggle,
        }),
    },
    documents: {
      registerFileType: tracked(registerFileType, bag),
      registerDocumentView(view) {
        return tracked(registerDocumentView, bag)({ ...view, pluginId: plugin.id });
      },
      getActive() {
        const active = pluginAppState().activeDocument;
        if (!active) return null;
        return {
          ...active,
          // Read on use: most callers want the path, and a long selection is
          // not free to serialize.
          get selection() {
            return window.getSelection()?.toString() ?? "";
          },
        };
      },
      onActiveChange: tracked(
        (listener) => onPluginAppStateChange("activeDocument", listener),
        bag,
      ),
      getRenderedHtml: () => prepareRenderedHtml({ inPage: true }),
      imageUrl: (path, documentPath) => documentImageUrl(path, documentPath, getWorkspaceRoot()),
    },
    workspace: { ...workspace, onChange: tracked(workspace.onChange, bag) },
    vault: { ...vault, onChange: tracked(vault.onChange, bag) },
    navigation: createNavigationApi(getWorkspaceRoot),
    assets: createAssetsApi(plugin.id),
    exporters: {
      register(exporter) {
        return tracked(exporters.register, bag)({ ...exporter, pluginId: plugin.id });
      },
      registerSiteTheme: tracked(siteThemes.register, bag),
    },
    // Dictionaries and engines live in the spellcheck module's own registries
    // (the speller and the settings UI read them directly); only the disposal
    // is routed through the plugin's bag here.
    spellcheck: {
      registerDictionary: tracked(registerDictionarySource, bag),
      registerEngine: tracked(registerSpellcheckEngine, bag),
    },
    settings: {
      get: (key) => settings[key] as never,
      set(key, value) {
        settings[key] = value;
        settingsBackend.save(plugin.id, key, value);
      },
    },
    i18n: {
      t: (key, values) => i18n.t(key, values ?? {}),
      onLanguageChange: tracked(subscribeToLanguage, bag),
    },
    notify,
    registerTranslations,
  };
}
