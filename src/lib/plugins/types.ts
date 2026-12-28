import type { ComponentType } from "react";
import type { Options } from "react-markdown";
import type { DictionaryContribution } from "@/lib/spellcheck/dictionarySources";
import type { SpellcheckEngine } from "@/lib/spellcheck/spellcheckEngines";
import type { Backlink, GraphEdge, GraphNode, TagCount } from "@/lib/vault";
import type { Disposer } from "./disposer";

export type { DictionaryContribution } from "@/lib/spellcheck/dictionarySources";
export type { SpellChecker, SpellcheckEngine } from "@/lib/spellcheck/spellcheckEngines";
export type { Backlink, GraphEdge, GraphNode, TagCount } from "@/lib/vault";
export type { Disposer } from "./disposer";

/** Capability a plugin requests; surfaced for user consent before enabling. */
export type PluginPermission = "workspace:read" | "workspace:write" | `network:${string}`;

/**
 * A remark or rehype plugin, in the shape react-markdown accepts (`plugin` or
 * `[plugin, options]`). Sourced from react-markdown's own types so the plugin
 * contract stays in lockstep with the renderer.
 */
export type MarkdownPlugin = NonNullable<Options["remarkPlugins"]>[number];

/**
 * 0.25.0: a rehype plugin that loads only once a document needs it, so a heavy
 * renderer (KaTeX for math) costs nothing until then.
 */
export interface LazyMarkdownPlugin {
  /** A cheap check of a document's markdown. True starts the load. */
  detect(markdown: string): boolean;
  /** Import the plugin. Runs once, for the first document `detect` accepts. */
  load(): Promise<MarkdownPlugin>;
}

/** What `registerRehypePlugin` accepts. */
export type RehypeContribution = MarkdownPlugin | LazyMarkdownPlugin;

/** What a fenced renderer receives. */
export interface FencedRendererProps {
  code: string;
  /**
   * Open an image zoomable over the document. Absent where the host offers no
   * zoom; exports strip the interactive attributes a render adds for it.
   */
  openLightbox?: (src: string, label: string) => void;
  /**
   * 0.28.0: replace the block's body with `code` in the open document, or the
   * whole file for a document that renders as this one block, as one edit the
   * user can undo. Resolves false, writing nothing, when the document no longer
   * holds the block as it rendered. Absent where the block cannot be saved: an
   * embedded note, a link preview, a canvas card, a notebook, AI chat, an export.
   */
  updateCode?: (code: string) => Promise<boolean>;
}

/**
 * A framework-agnostic fenced renderer: draws into `el` the way the panel
 * mounts do, with no dependency on the app's React. When the block's props
 * change, the previous cleanups run and it is mounted again over its previous
 * output, so it can keep that on screen until the new render is ready (set
 * `aria-busy` on `el` meanwhile).
 */
export interface FencedRendererMount {
  mount(
    el: HTMLElement,
    props: FencedRendererProps,
    registerCleanup: (cleanup: Disposer) => void,
  ): void;
}

export interface FencedRendererOptions {
  /**
   * Light-theme markup (typically an SVG) for print, PDF, and website export,
   * which cannot reuse a live render drawn in the app theme's colors. The host
   * sanitizes it before it reaches the document, and a website export drops
   * its image references other than `data:` URLs.
   */
  renderStatic?: (code: string) => Promise<string>;
}

/** Renders a fenced code block of `language` (e.g. ```d2). */
export interface FencedRendererContribution {
  language: string;
  render: ComponentType<FencedRendererProps> | FencedRendererMount;
}

/**
 * A document type a plugin opens. Files with these extensions open in the
 * viewer and render as one fenced `language` block, so pair it with a fenced
 * renderer for that language.
 */
export interface FileTypeContribution {
  /** Extensions without the dot, e.g. `["d2"]`. */
  extensions: readonly string[];
  language: string;
}

/**
 * Declarative metadata shipped alongside a plugin's built `main.js`. Mirrors the
 * `manifest.json` an installed plugin folder contains.
 */
export interface PluginManifest {
  /** Reverse-DNS unique id, e.g. `com.author.slides`. */
  id: string;
  name: string;
  /** The plugin's own semver. */
  version: string;
  /**
   * Plugin API version this plugin targets. While the API major is 0, any
   * version inside the host's compatibility window (floor through current)
   * loads; from 1.0 on, exact or caret semver ranges apply.
   */
  apiVersion: string;
  description?: string;
  /** Entry file relative to the plugin folder. Defaults to `main.js`. */
  main?: string;
  /** Capabilities requested; shown on the consent screen before first enable. */
  permissions?: PluginPermission[];
  /**
   * Run in a dedicated worker instead of the app context. Sandboxed plugins
   * get no DOM and network fenced to their `network:` permissions, but only
   * the non-UI API subset: commands, styles, color schemes, exporters, file
   * types, workspace, assets, spellcheck dictionaries, settings, notify, and
   * registering translations. No
   * markdown pipeline, document views, panel or overlay mounts, reading the
   * rendered document, app state (the active document, the vault,
   * navigation), spell-check engines, or reading translations.
   *
   * Absent defaults to `true`: isolation is the default, and only an explicit
   * `false` opts into full trust, which needs a distinct user grant.
   */
  sandbox?: boolean;
  /**
   * The files the plugin consists of (must include `main`). Installs copy
   * exactly these out of a package or folder, and `ctx.assets` reads are
   * limited to them. Omitted for a single-file plugin.
   */
  files?: string[];
}

/**
 * An installed plugin as returned by the Rust `list_plugins` / `install_plugin`
 * commands: validated manifest fields plus the entry file's source text, ready
 * for the loader.
 */
export interface InstalledPlugin {
  id: string;
  name: string;
  version: string;
  apiVersion: string;
  description?: string;
  /** Capabilities the plugin declares; shown to the user before install. */
  permissions?: string[];
  /**
   * Run isolated in a worker; see {@link PluginManifest.sandbox}. Always set:
   * Rust resolves the manifest default (absent = true) before serializing.
   */
  sandbox: boolean;
  /** Manifest-declared files; see {@link PluginManifest.files}. */
  files?: string[];
  /** Absolute path of the installed plugin folder. */
  dir: string;
  /** Source text of the plugin's ESM entry file. */
  mainSource: string;
}

/**
 * Metadata of a picked-but-not-yet-installed plugin folder, as returned by the
 * Rust `inspect_plugin` command. Backs the pre-install consent dialog.
 */
export interface PluginInspection {
  id: string;
  name: string;
  version: string;
  description?: string;
  permissions: string[];
  sandbox: boolean;
}

/** A command contributed to the palette. */
export interface CommandContribution {
  id: string;
  title: string;
  run: () => void | Promise<void>;
  /** 0.26.0: also list it in this menu (desktop). */
  menu?: "file" | "view";
  /**
   * 0.26.0: the default keyboard shortcut, as an accelerator such as
   * "CmdOrCtrl+Shift+T". It must hold CmdOrCtrl or Alt, and cannot be a chord
   * text editing needs (CmdOrCtrl with A, C, V, X, Y, Z, or Shift+Z); one the
   * app does not take is dropped and the command stays. The user can rebind
   * it under Settings, Hotkeys.
   */
  shortcut?: string;
  /** 0.26.0: offer the command only while a folder workspace is open. */
  when?: "workspace";
  /**
   * 0.30.0: SVG markup shown beside the title in the palette and on the action
   * bar. Drawn as a mask in the text color, so only its shape counts.
   */
  icon?: string;
  /**
   * 0.30.0: also show the command as a button on the action bar, beside the
   * tabs. It needs an `icon`; without one it gets no button and the command
   * stays.
   */
  actionBar?: boolean;
}

/** A command as the host holds it, stamped with the plugin that added it. */
export interface CommandEntry extends CommandContribution {
  pluginId: string;
}

/**
 * Renders into a host-provided container. The mount boundary is deliberately
 * framework-agnostic: vanilla JS writes into `el` directly, and any framework
 * can hydrate it. Register teardown (event listeners, timers, framework
 * unmount) via `registerCleanup`; the host runs it on unload. Passing cleanup
 * through a callback keeps the return type plain `void`, so a mount that needs
 * no teardown is just `(el) => { ... }`.
 */
export interface MountContribution {
  id: string;
  mount: (el: HTMLElement, registerCleanup: (cleanup: Disposer) => void) => void;
}

/** A status bar item contribution. */
export type StatusBarItemContribution = MountContribution;

/** A stylesheet contributed by a plugin, injected after the app styles. */
export interface StyleContribution {
  css: string;
}

/**
 * 0.28.0: a color scheme for the picker in Settings > Appearance. Its CSS sets
 * the app's color tokens on `:root` and `:root.dark`.
 */
export interface ColorSchemeContribution {
  /** Unique within the plugin; two plugins may use the same id. */
  id: string;
  /** The scheme's name in the picker. */
  label: string;
  css: string;
}

/** A color scheme as the host holds it, stamped with the plugin that added it. */
export interface ColorSchemeEntry extends ColorSchemeContribution {
  pluginId: string;
  /** `<pluginId>:<id>`, the value the Appearance setting stores. */
  key: string;
}

/** A titled sidebar section contribution. */
export interface SidebarPanelContribution extends MountContribution {
  /** Section heading shown above the panel in the sidebar. */
  title: string;
  /**
   * 0.26.0: `"files"` puts the panel in the Files panel, below the tree, as a
   * block the user can collapse and resize, whether or not the note has
   * headings. Absent or `"outline"` keeps it below the outline.
   */
  location?: "outline" | "files";
  /**
   * 0.26.0: height bounds of a `files` block in pixels: the smallest the
   * divider allows, and how far the block grows on its own before it scrolls.
   * Both must be finite and not negative, or the panel is refused.
   */
  frame?: { min: number; naturalMax?: number };
  /**
   * 0.26.0: fills the heading of a `files` block after its title (a count, a
   * button). While the block is collapsed, the block element around both
   * mounts carries `data-collapsed`, for a stylesheet to key on.
   */
  mountHeading?: MountContribution["mount"];
}

/** A sidebar panel as the host holds it, stamped with the plugin that added it. */
export interface SidebarPanelEntry extends SidebarPanelContribution {
  pluginId: string;
}

/**
 * 0.30.0: a view that opens in a tab of its own, beside the document tabs. The
 * tab belongs to the open workspace: it is restored with the workspace's
 * session, joins back and forward history, and closes with the workspace or
 * when the view is removed. Closing the window does not wait for its cleanup,
 * so a view saves what it edits as it goes. A `position: fixed` element is placed
 * against the view, which clips it, not against the window; one that has to leave
 * the view is an overlay ({@link UiRegistryApi.openOverlay}).
 */
export interface TabViewContribution extends MountContribution {
  /** The tab's label, read whenever the tab bar draws. */
  title: () => string;
  /** SVG markup for the tab's icon; see {@link CommandContribution.icon}. */
  icon?: string;
  /** Run by View > Zoom In, Zoom Out, and Actual Size while the tab is in front. */
  zoom?: { in: () => void; out: () => void; reset: () => void };
}

/** A tab view as the host holds it, stamped with the plugin that added it. */
export interface TabViewEntry extends TabViewContribution {
  pluginId: string;
}

/** 0.30.0: the open document a {@link DocumentViewContribution} draws. */
export interface ViewedDocument {
  /** Absolute path. */
  readonly path: string;
  /** Its text now. */
  getText(): string;
  /**
   * Run `listener` after the text changes other than by the view's own
   * {@link commit}, as when the file changes on disk or an edit is undone.
   */
  onChange(listener: () => void): Disposer;
  /** Whether the tab is being read or edited; always `view` for a view that is not `editable`. */
  getMode(): "view" | "edit";
  /** Run `listener` after {@link getMode} changes. */
  onModeChange(listener: () => void): Disposer;
  /**
   * Make `text` the whole document, as one step of the tab's undo history and
   * unsaved until the app saves it like any other edit. False when the view or
   * its tab is gone and nothing changed. Throws for a view that is not
   * `editable`.
   */
  commit(text: string): boolean;
}

/** 0.30.0: what an editable view shows once the user has picked a file and it has settled. */
export interface DocumentViewSnapshot {
  /** The element the view drew into, for geometry and computed styles. Leave it as it is. */
  live: HTMLElement;
  /**
   * A copy of it to build the export from, with every checkbox as on screen.
   * The app embeds the images of what you return and removes what a plugin's
   * block shows only in the app. Move nodes out of the copy rather than cloning
   * them, so that `html` and `epub` get their diagrams drawn for the page.
   */
  copy: HTMLElement;
}

export type DocumentViewPageFormat = "html" | "epub" | "docx";

/** 0.30.0: a rectangle of an {@link ExportedBoard}, in CSS pixels from the board's top left. */
export interface ExportedBox {
  /** A group is drawn under the edges, a card over them. */
  kind: "group" | "card";
  x: number;
  y: number;
  width: number;
  height: number;
  /** A color as `#rrggbb` or the `rgb()` a computed style gives. */
  borderColor: string;
  /** A color in the same forms; the text on it is dark. */
  background: string;
  /** Small text at the top of a group. */
  label?: string;
  /** What a card holds: the element's children become selectable text, vector drawings, and PNG or JPEG images. */
  content?: HTMLElement;
}

/** 0.30.0: a drawing laid out on one page of its own size. */
export interface ExportedBoard {
  /** In CSS pixels. */
  width: number;
  height: number;
  boxes: ExportedBox[];
  /** An SVG document of the board's size for the lines between boxes, with no CSS of its own. */
  edges: string;
}

/**
 * 0.30.0: how an editable view is exported. Both functions answer at once,
 * without a promise, and return null when there is nothing to export.
 */
export interface DocumentViewExports {
  /**
   * The page for a format that carries HTML. The app's styles and the plugin's
   * travel with `html` and `epub`; `docx` keeps text, headings, lists,
   * tables, and links alone.
   */
  page(view: DocumentViewSnapshot, format: DocumentViewPageFormat): HTMLElement | null;
  /** The board drawn to PDF. */
  board(view: DocumentViewSnapshot): ExportedBoard | null;
}

/** 0.30.0: how the app offers a new document of a {@link DocumentViewContribution}'s type. */
export interface NewDocumentContribution {
  /** The label of the entry, such as "New Canvas", read whenever it is drawn. */
  title: () => string;
  /** SVG markup for its icon; see {@link CommandContribution.icon}. */
  icon?: string;
  /** What the new file holds. */
  content: string;
}

/**
 * 0.30.0: a view of a whole document, for the extensions a plugin owns. Unless
 * it is `editable`, the app scrolls it, searches it, prints and exports what it
 * draws, and shows the file's source beside it in split mode and in place of it
 * in edit mode, and nothing is written back to the file.
 */
export interface DocumentViewContribution {
  /** Unique within the plugin. */
  id: string;
  /** Extensions without the dot, opened the way a {@link FileTypeContribution}'s are. */
  extensions: readonly string[];
  /** The language the source is highlighted as. */
  language: string;
  /** Names the document type in the Open File dialog, read whenever it opens. */
  title: () => string;
  /** SVG markup for its files' icon wherever the app lists them; see {@link CommandContribution.icon}. */
  icon?: string;
  /**
   * Adds a "New ..." entry to the file tree's menu and the empty workspace. The
   * file is named "Untitled" with the first of {@link extensions}, and opens in
   * edit mode.
   */
  create?: NewDocumentContribution;
  /**
   * The prose in the document's text, for what reads the open document: the
   * assistant and read aloud. Null when there is none. Without it, they get
   * nothing. Runs on every edit, so answer fast.
   */
  toText?: (text: string) => string | null;
  /**
   * The view edits the document through {@link ViewedDocument.commit}. It then
   * fills the tab in view and edit mode alike, scrolls itself, and has no
   * split mode, find, or print, and an export only through {@link exports}.
   * Commit what the user is typing when its field loses focus, which the app
   * sees to before it saves, exports or closes the tab or changes its mode, and
   * in a cleanup, the last moment a commit is taken. Undo keys pressed in a
   * text field are left to that field. Escape leaves focus mode unless the view
   * calls `preventDefault()` on it. The view clips what it draws, a
   * `position: fixed` element included.
   */
  editable?: boolean;
  /** How an `editable` view is exported; without it, it is not. */
  exports?: DocumentViewExports;
  /**
   * Draw the document into `el`, and again when {@link ViewedDocument.onChange}
   * says so. While something in it is still pending, mark its element
   * `aria-busy="true"` so exports wait. A mount that throws leaves the source
   * on screen instead. What a view that is not `editable` draws is
   * exported as it is, links included.
   */
  mount: (
    el: HTMLElement,
    doc: ViewedDocument,
    registerCleanup: (cleanup: Disposer) => void,
  ) => void;
}

/** A document view as the host holds it, stamped with the plugin that added it. */
export interface DocumentViewEntry extends DocumentViewContribution {
  pluginId: string;
}

/** 0.30.0: an entry of a {@link ContextMenuContribution} that does something. */
export interface MenuActionItem {
  kind: "action";
  label: string;
  onSelect: () => void;
  /** Marks a destructive action. */
  danger?: boolean;
}

/** 0.30.0: an entry of a {@link ContextMenuContribution}. */
export type MenuItem =
  | MenuActionItem
  | { kind: "separator" }
  | { kind: "submenu"; label: string; items: MenuActionItem[] };

/** 0.30.0: a menu at a point of the window, as a `contextmenu` event gives it. */
export interface ContextMenuContribution {
  /** In CSS pixels from the window's top left; the app keeps the menu on screen. */
  x: number;
  y: number;
  items: MenuItem[];
}

/** 0.26.0: a list of workspace files shown in place of the file tree. */
export interface FileTreeFilter {
  /** Heading above the list, e.g. `#project (3)`. */
  label: string;
  /**
   * Workspace files in the order to list them, absolute or relative to the
   * workspace root. A path outside the workspace is refused.
   */
  paths: readonly string[];
  /** The user dismissed the list; dispose the filter. */
  onClear: () => void;
}

/**
 * A settings UI contribution, shown under the plugin's row in the Settings Plugins tab.
 * The host keys it by plugin id, so each plugin has at most one panel.
 */
export interface SettingsPanelContribution extends MountContribution {
  /** Set by the host to the owning plugin's id. */
  pluginId: string;
}

/** 0.26.0: a tab in Workspace Settings. */
export interface WorkspaceSettingsPanelContribution extends MountContribution {
  /** The tab's label. */
  title: string;
}

/** A Workspace Settings tab as the host holds it, stamped with the plugin that added it. */
export interface WorkspaceSettingsPanelEntry extends WorkspaceSettingsPanelContribution {
  pluginId: string;
}

/** 0.26.0: what an exporter needs to make its output look like the app. */
export interface ExportDocument {
  /** Plain text; escape it before putting it in markup. */
  title: string;
  /**
   * Every style rule the app applies, so the body HTML renders as it does in
   * the app. Safe to place inside a `<style>` element: `</` arrives as `<\/`.
   */
  css: string;
  dark: boolean;
}

/**
 * An export format contribution. The host runs the shared pipeline (prepare
 * the rendered document, ask for a save location, write the file); the plugin
 * only turns HTML into bytes.
 */
export interface ExporterContribution {
  id: string;
  /** Palette and File > Export label, e.g. "reveal.js slides". */
  label: string;
  /** File extension without the dot, e.g. "html". */
  extension: string;
  /** Convert the prepared document HTML into file contents. */
  build: (bodyHtml: string, doc: ExportDocument) => Promise<Uint8Array | string>;
}

/** An exporter as the host holds it, stamped with the plugin that added it. */
export interface ExporterEntry extends ExporterContribution {
  pluginId: string;
}

/** 0.26.0: content shown over the whole app, with the window taken fullscreen. */
export interface OverlayContribution extends MountContribution {
  /** Accessible name of the overlay. */
  label: string;
}

export interface CommandRegistryApi {
  register(command: CommandContribution): Disposer;
}

export interface UiRegistryApi {
  /**
   * Not available to sandboxed plugins: mounting needs a live DOM element and
   * the sandbox is a worker. Calling it there throws, naming the method. A
   * plugin that contributes UI must declare `"sandbox": false`, and the same
   * applies to {@link addSidebarPanel} and {@link addSettingsPanel}.
   */
  addStatusBarItem(item: StatusBarItemContribution): Disposer;
  /** Not available to sandboxed plugins; see {@link addStatusBarItem}. */
  addSidebarPanel(panel: SidebarPanelContribution): Disposer;
  /** One settings panel per plugin; the host keys it by the plugin's id. Not
   *  available to sandboxed plugins; see {@link addStatusBarItem}. */
  addSettingsPanel(panel: MountContribution): Disposer;
  /**
   * 0.26.0: add a tab to Workspace Settings, for what the plugin keeps per
   * workspace (see {@link WorkspaceApi.getSettings}). Not available to
   * sandboxed plugins; see {@link addStatusBarItem}.
   */
  addWorkspaceSettingsPanel(panel: WorkspaceSettingsPanelContribution): Disposer;
  /**
   * 0.26.0: open an overlay over the whole app, replacing any open one. Escape
   * closes it and runs its cleanups, as does the returned disposer. Not
   * available to sandboxed plugins; see {@link addStatusBarItem}.
   */
  openOverlay(overlay: OverlayContribution): Disposer;
  /**
   * 0.30.0: open one of the app's menus, replacing any open one. It closes
   * when the user picks an entry or dismisses it, or through the returned
   * disposer. Call `preventDefault` on the `contextmenu` event it answers, or
   * the app opens its own menu too. Throws for a malformed menu. Not available
   * to sandboxed plugins; see {@link addStatusBarItem}.
   */
  showContextMenu(menu: ContextMenuContribution): Disposer;
  /**
   * 0.26.0: list `paths` in place of the file tree until the returned disposer
   * runs. One filter shows at a time, the newest. Throws for a malformed
   * filter, a path outside the workspace, or when no workspace is open. Not
   * available to sandboxed plugins.
   */
  filterFileTree(filter: FileTreeFilter): Disposer;
  /**
   * 0.30.0: register a view that opens in a tab; see
   * {@link TabViewContribution}. Throws without an id, a title function, and a
   * mount function, or for an icon that is not a string. Not available to
   * sandboxed plugins; see {@link addStatusBarItem}.
   */
  registerTabView(view: TabViewContribution): Disposer;
  /**
   * 0.30.0: open the tab of a view this plugin registered, or switch to it.
   * Throws for a view it has not registered, and does nothing while no
   * workspace is open. Not available to sandboxed plugins.
   */
  openTab(viewId: string): void;
  /**
   * 0.30.0: run `listener` after the app's colors change: light or dark, the
   * picked color scheme, or a plugin stylesheet. For a view that draws with
   * the CSS variables' values, such as a canvas; CSS follows by itself. Not
   * available to sandboxed plugins.
   */
  onThemeChange(listener: () => void): Disposer;
  /**
   * 0.28.0: offer a color scheme in the Settings > Appearance picker. Only the
   * scheme the user picks is injected, after the app styles and before
   * {@link addStyles} sheets. Throws when the id or label is not a non-empty
   * string or the css is not a string. In the sandbox such a scheme, or one
   * whose CSS references a URL, is dropped with a console error instead.
   * Removed automatically when the plugin unloads.
   */
  addColorScheme(scheme: ColorSchemeContribution): Disposer;
  /**
   * Inject a stylesheet after the app styles (custom CSS; a scheme the user
   * should be able to pick goes through {@link addColorScheme}). Removed
   * automatically when the plugin unloads.
   */
  addStyles(css: string): Disposer;
}

/**
 * A theme for the exported website. Its CSS is appended to the site's shared
 * style.css after the built-in chrome, so it can restyle anything: the
 * `.glyph-site-header`, `.glyph-site-nav`, `.glyph-site-outline`, and
 * `.markdown-body` content column. Selected per workspace via the `theme`
 * field of `.glyph/site.json`.
 */
export interface SiteThemeContribution {
  /** Id referenced from `.glyph/site.json`, e.g. `"solarized"`. */
  id: string;
  /** Human-readable name shown in docs and error messages. */
  label: string;
  css: string;
}

export interface ExportersRegistryApi {
  register(exporter: ExporterContribution): Disposer;
  /** Contribute a theme for the website export. */
  registerSiteTheme(theme: SiteThemeContribution): Disposer;
}

/**
 * Per-plugin persisted key-value settings. Hydrated before `activate`, so
 * `get` is synchronous; `set` persists in the background.
 */
export interface PluginSettingsApi {
  get<T = unknown>(key: string): T | undefined;
  set(key: string, value: unknown): void;
}

export interface SpellcheckRegistryApi {
  /**
   * Contribute a spell-check dictionary for a language. It appears in the
   * Settings language picker under `label`, and `load` runs only when the user
   * selects the language, returning the Hunspell `.aff`/`.dic` text (refused
   * past 32 million characters combined). Registering an already-known code
   * (including "en" from the core English dictionary) replaces it; the
   * disposer removes the dictionary, drops any cached checker built from it,
   * and restores the one it replaced.
   */
  registerDictionary(dictionary: DictionaryContribution): Disposer;
  /**
   * 0.28.0: Check every dictionary with this engine instead of the built-in
   * one, which reads common Hunspell rules but not compounding. Open
   * dictionaries are rebuilt with it, and the disposer frees what it built and
   * restores the previous engine. Each `create` call returns a new checker,
   * which the app owns: it calls the checker's optional `dispose` once its
   * dictionary or engine is replaced, and never calls it again. A checker
   * that throws is freed and stops checking its language. Not available to
   * sandboxed plugins: the editor checks each word synchronously.
   */
  registerEngine(engine: SpellcheckEngine): Disposer;
}

/** 0.30.0: options of {@link MarkdownRegistryApi.mount}. */
export interface MarkdownMountOptions {
  /** The document the markdown belongs to; its relative images resolve against it. */
  filePath?: string;
  /**
   * The user clicked the checkbox of the task on this line (from 1) of the
   * markdown. Change the text there and mount it again. Without it the
   * checkboxes cannot be clicked.
   */
  onTaskToggle?: (line: number) => void;
}

export interface MarkdownRegistryApi {
  /** Add a remark plugin (runs after the built-in remark plugins). */
  registerRemarkPlugin(plugin: MarkdownPlugin): Disposer;
  /**
   * Add a rehype plugin (runs after the built-in rehype plugins, incl. sanitize).
   * 0.25.0: a {@link LazyMarkdownPlugin} loads only for documents that need it.
   *
   * Math: wrap rendered math in an element carrying its TeX source in
   * `data-math-source`, plus `data-math-display` for block math. PDF export
   * captures block math, and any text block holding math, as an image; Word,
   * and PDF when a capture fails, fall back to the source.
   */
  registerRehypePlugin(plugin: RehypeContribution): Disposer;
  /**
   * Render fenced ```<language> blocks, with a {@link FencedRendererMount} or
   * a React component. While a render is still pending, mark its element
   * `aria-busy="true"` so exports wait.
   */
  registerFencedRenderer(
    language: string,
    render: ComponentType<FencedRendererProps> | FencedRendererMount,
    options?: FencedRendererOptions,
  ): Disposer;
  /**
   * 0.30.0: render `markdown` into `el` the way the app renders a document:
   * sanitized HTML, highlighting, and whatever plugins add. Give `el` the
   * `markdown-body` class for the app's styles and leave its content to the app
   * until the returned disposer runs. `el` must be an element of the plugin's
   * own that nothing else renders into. To change the markdown, dispose and mount
   * again on the same element; what did not change stays in place. Throws for
   * an element that already holds a mount. Not available to sandboxed plugins.
   */
  mount(el: HTMLElement, markdown: string, options?: MarkdownMountOptions): Disposer;
}

/** Read the translations a plugin registered. Not available to sandboxed plugins. */
export interface I18nApi {
  /** Translate `namespace:key` in the app's current language, with i18next `{{name}}` values. */
  t(key: string, values?: Record<string, unknown>): string;
  /** Run `listener` after the app switches language, to refresh strings already on screen. */
  onLanguageChange(listener: () => void): Disposer;
}

/** 0.26.0: the document in the active tab. */
export interface ActiveDocument {
  /** Absolute path, or the placeholder name of a document not saved yet. */
  path: string;
  /** Its text, unsaved edits included; null while it loads or when it has none (an image). */
  text: string | null;
  /** The text the user has selected in the window, empty when none. */
  selection: string;
}

export interface DocumentsRegistryApi {
  /** Open files with these extensions as one fenced block; see {@link FileTypeContribution}. */
  registerFileType(fileType: FileTypeContribution): Disposer;
  /**
   * 0.30.0: open files with these extensions in a view of the plugin's own; see
   * {@link DocumentViewContribution}. Throws for a malformed view or an
   * extension the app has a viewer for. Not available to sandboxed plugins.
   */
  registerDocumentView(view: DocumentViewContribution): Disposer;
  /**
   * 0.26.0: the active document, or null when no document tab is active. Needs
   * no permission: a plugin in the app context can read the window anyway. Not
   * available to sandboxed plugins.
   */
  getActive(): ActiveDocument | null;
  /**
   * 0.26.0: run `listener` when another document becomes active, or none.
   * Typing in the active one does not count. Not available to sandboxed plugins.
   */
  onActiveChange(listener: () => void): Disposer;
  /**
   * 0.26.0: the active document's rendered HTML as exporters receive it, or
   * null when nothing is rendered. Rejects when the document, or a part of it,
   * failed to render. A local image that could not be inlined keeps a URL only
   * the app can show; an exporter gets none. Not available to sandboxed plugins:
   * they see document content only through an export the user runs.
   */
  getRenderedHtml(): Promise<string | null>;
  /**
   * 0.30.0: a URL for an `<img>` showing the image file at `path`, relative to
   * the folder of the document at `documentPath`. Null when `path` is no image,
   * or when it leads out of the workspace the document is in. Not available to
   * sandboxed plugins.
   */
  imageUrl(path: string, documentPath: string): Promise<string | null>;
}

/**
 * 0.26.0: read-only queries over the workspace index. Requires the
 * `workspace:read` permission; paths are absolute. Not available to sandboxed
 * plugins.
 */
export interface VaultApi {
  /** Every indexed note and the resolved links between them. */
  graph(): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }>;
  /** Inbound links to the note at `path`. */
  backlinks(path: string): Promise<Backlink[]>;
  /** Every tag with the number of files carrying it or a tag nested under it. */
  tags(): Promise<TagCount[]>;
  /** Files carrying `tag` or a tag nested under it. */
  pathsWithTag(tag: string): Promise<string[]>;
  /**
   * Whether indexing stopped short of the whole workspace (it is too large).
   * Every other answer then covers only the part that was indexed.
   */
  status(): Promise<{ truncated: boolean }>;
  /** Run `listener` after the index changes: an edit, a rename, another workspace. */
  onChange(listener: () => void): Disposer;
}

/** 0.26.0: move the app to a document. Not available to sandboxed plugins. */
export interface NavigationApi {
  /**
   * Open a workspace file in a tab, or switch to its tab. `path` is absolute
   * or relative to the workspace root, and a path outside it throws. `line`
   * (1-based) scrolls the rendered document to that source line; it has no
   * effect when the note opens in another window or shows no rendered view.
   * Needs no permission.
   */
  openFile(path: string, options?: { line?: number }): void;
  /**
   * 0.30.0: open a link in the user's browser, or mail or phone app, asking
   * first when the user's settings say so. Throws for a scheme other than
   * `http`, `https`, `mailto`, and `tel`. Needs no permission.
   */
  openExternal(url: string): void;
}

/** 0.26.0: what {@link WorkspaceApi.createFile} did. */
export interface CreatedFile {
  /** Absolute path of the file, spelled as it is on disk. */
  path: string;
  /** False when a file was already there and was left as it is. */
  created: boolean;
}

/**
 * Mediated access to the opened workspace. Reading requires the plugin to
 * declare the `workspace:read` permission and writing `workspace:write`; paths
 * are workspace-relative and confined to the workspace root.
 */
export interface WorkspaceApi {
  /** Read a file inside the workspace (workspace-relative path). */
  readFile(path: string): Promise<string>;
  /** List the workspace's markdown files (absolute paths). */
  listFiles(): Promise<string[]>;
  /**
   * 0.26.0: absolute path of the opened workspace, or null when none is open.
   * Not available to sandboxed plugins.
   */
  getRoot(): string | null;
  /**
   * 0.26.0: run `listener` when the workspace opens, closes, or changes. Not
   * available to sandboxed plugins.
   */
  onChange(listener: () => void): Disposer;
  /**
   * 0.26.0: create a file (workspace-relative path) with `content`, along with
   * any folders it needs. It never replaces a file: one that is already there
   * is left as it is and reported with `created: false`. A hidden file or
   * folder (a name starting with a dot) is refused. Requires the
   * `workspace:write` permission. Not available to sandboxed plugins.
   */
  createFile(path: string, content?: string): Promise<CreatedFile>;
  /**
   * 0.26.0: what this plugin keeps for the opened workspace, empty when it has
   * saved nothing. It lives in the workspace's `.glyph/config.json`, so it
   * travels with the folder and can be edited by hand: check the values.
   * Requires the `workspace:read` permission. Not available to sandboxed
   * plugins.
   */
  getSettings(): Promise<Record<string, unknown>>;
  /**
   * 0.26.0: replace what this plugin keeps for the opened workspace, at most
   * 64 KiB as JSON. Requires the `workspace:write` permission. Not available
   * to sandboxed plugins.
   */
  setSettings(settings: Record<string, unknown>): Promise<void>;
}

/**
 * Read the plugin's own bundled files (the manifest-declared `files`). No
 * permission needed: it is the plugin's own reviewed content. Paths are as
 * declared in the manifest, e.g. `assets/fa.dic`.
 */
export interface AssetsApi {
  readText(path: string): Promise<string>;
  readBinary(path: string): Promise<Uint8Array>;
}

/**
 * The capability object passed to {@link PluginModule.activate}. It is the only
 * door a plugin has to the host; there is no direct `invoke`. Every
 * registration returns a {@link Disposer}; the host collects them and runs
 * them on unload, so a plugin that only registers needs no `deactivate`.
 */
export interface GlyphPluginContext {
  readonly apiVersion: string;
  readonly commands: CommandRegistryApi;
  readonly ui: UiRegistryApi;
  readonly markdown: MarkdownRegistryApi;
  readonly documents: DocumentsRegistryApi;
  readonly workspace: WorkspaceApi;
  readonly vault: VaultApi;
  readonly navigation: NavigationApi;
  readonly assets: AssetsApi;
  readonly exporters: ExportersRegistryApi;
  readonly spellcheck: SpellcheckRegistryApi;
  readonly settings: PluginSettingsApi;
  readonly i18n: I18nApi;
  notify(message: string): void;
  /**
   * Register (or extend) translations for a locale + namespace. A plugin ships
   * its own strings and reads them through the host's i18n; the bundle is
   * deep-merged, so it augments rather than replaces existing keys.
   */
  registerTranslations(locale: string, namespace: string, resources: Record<string, unknown>): void;
}

/**
 * The shape a plugin's entry module must default-export. The manifest lives in
 * `manifest.json` next to the entry file, not in code.
 */
export interface PluginModule {
  activate(ctx: GlyphPluginContext): void | Promise<void>;
  deactivate?(): void;
}
