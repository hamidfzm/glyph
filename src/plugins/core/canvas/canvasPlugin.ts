// The canvas core plugin: .canvas files (the JSON Canvas format) drawn and
// edited as a board. It reaches the app only through the public plugin API and
// imports nothing outside its own folder but the public plugin types and React,
// which it renders with in a root of its own. The app keeps the text, its undo
// history and its saves, draws the markdown in the cards, and writes the exports.

import { createElement } from "react";
import type { PluginModule } from "@/lib/plugins/types";
import { CanvasBoard } from "./CanvasBoard";
import styles from "./canvas.css?inline";
import { canvasDisplayText } from "./canvasText";
import { canvasExports } from "./exports";
import { CANVAS_ICON, NEW_CANVAS_ICON } from "./icons";
import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fa from "./locales/fa.json";
import zh from "./locales/zh.json";
import { mountReact } from "./mountReact";
import { serializeCanvas } from "./serialize";

const NAMESPACE = "glyph.core.canvas";

const plugin: PluginModule = {
  activate(ctx) {
    for (const [locale, resources] of Object.entries({ en, de, es, fa, zh })) {
      ctx.registerTranslations(locale, NAMESPACE, resources);
    }
    const t = (key: string, values?: Record<string, unknown>) =>
      ctx.i18n.t(`${NAMESPACE}:${key}`, values);
    ctx.ui.addStyles(styles);
    ctx.documents.registerDocumentView({
      id: "canvas",
      extensions: ["canvas"],
      language: "json",
      title: () => t("title"),
      icon: CANVAS_ICON,
      create: {
        title: () => t("newCanvas"),
        icon: NEW_CANVAS_ICON,
        content: serializeCanvas({ nodes: [], edges: [] }),
      },
      toText: canvasDisplayText,
      editable: true,
      exports: canvasExports,
      mount(el, doc, registerCleanup) {
        el.classList.add("glyph-canvas-host");
        // React draws after this returns, so an export could find `el` empty.
        el.setAttribute("aria-busy", "true");
        const handleDrawn = () => el.removeAttribute("aria-busy");
        registerCleanup(handleDrawn);
        const openEdits = new Set<() => void>();
        registerCleanup(() => {
          for (const end of openEdits) end();
        });
        const board = createElement(CanvasBoard, {
          doc,
          services: {
            t,
            mountMarkdown: ctx.markdown.mount,
            imageUrl: ctx.documents.imageUrl,
            openFile: ctx.navigation.openFile,
            openExternal: ctx.navigation.openExternal,
            showContextMenu: ctx.ui.showContextMenu,
            openEdits,
          },
          i18n: ctx.i18n,
          workspace: ctx.workspace,
          onDrawn: handleDrawn,
        });
        mountReact(el, board, registerCleanup);
      },
    });
  },
};

export default plugin;
