// The graph core plugin: the workspace's notes and the links between them, as
// a view in a tab of its own. It reaches the app only through the public
// plugin API and imports nothing outside its own folder but the public plugin
// types, React, which it renders with in a root of its own, and d3-force.

import { createElement } from "react";
import type { PluginModule } from "@/lib/plugins/types";
import { GraphTab } from "./GraphTab";
import { GRAPH_ICON } from "./graphIcon";
import { createGraphStore } from "./graphStore";
import { pruneGraphViews } from "./graphViewStore";
import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fa from "./locales/fa.json";
import zh from "./locales/zh.json";
import { mountReact } from "./mountReact";
import type { ZoomTarget } from "./useGraphZoomCommands";
import { workspaceName } from "./workspaceName";

const NAMESPACE = "glyph.core.graph";
const VIEW_ID = "graph";

const plugin: PluginModule = {
  activate(ctx) {
    for (const [locale, resources] of Object.entries({ en, de, es, fa, zh })) {
      ctx.registerTranslations(locale, NAMESPACE, resources);
    }
    const t = (key: string, values?: Record<string, unknown>) =>
      ctx.i18n.t(`${NAMESPACE}:${key}`, values);
    const store = createGraphStore(ctx);
    // Nothing pruned the view memory while the plugin was off, and its workspace may have closed.
    pruneGraphViews(new Set());
    const zoomTarget: ZoomTarget = { current: null };

    // Registered once: the title is read whenever the tab bar draws, so it
    // follows the language and the workspace by itself.
    ctx.ui.registerTabView({
      id: VIEW_ID,
      title: () => t("tabLabel", { name: workspaceName(ctx.workspace.getRoot()) }),
      icon: GRAPH_ICON,
      zoom: {
        in: () => zoomTarget.current?.zoomIn(),
        out: () => zoomTarget.current?.zoomOut(),
        reset: () => zoomTarget.current?.zoomReset(),
      },
      mount(el, registerCleanup) {
        const tab = createElement(GraphTab, {
          store,
          t,
          i18n: ctx.i18n,
          onOpenFile: (path) => ctx.navigation.openFile(path),
          onThemeChange: ctx.ui.onThemeChange,
          zoomTarget,
        });
        mountReact(el, tab, registerCleanup);
      },
    });

    const addOpenCommand = () =>
      ctx.commands.register({
        id: "open",
        title: t("open"),
        icon: GRAPH_ICON,
        shortcut: "CmdOrCtrl+G",
        when: "workspace",
        menu: "view",
        actionBar: true,
        run: () => ctx.ui.openTab(VIEW_ID),
      });

    // A command's title is read when it is registered, so a language switch
    // registers it again.
    let removeOpenCommand = addOpenCommand();
    ctx.i18n.onLanguageChange(() => {
      removeOpenCommand();
      removeOpenCommand = addOpenCommand();
    });

    // The plugin is not told when its tab closes, so a camera and a layout are
    // remembered for as long as their workspace stays open.
    ctx.workspace.onChange(() => {
      const root = ctx.workspace.getRoot();
      pruneGraphViews(new Set(root ? [root] : []));
    });
  },
};

export default plugin;
