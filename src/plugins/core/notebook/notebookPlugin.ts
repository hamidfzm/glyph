// The notebook core plugin: .ipynb files drawn as their cells. It reaches the
// app only through the public plugin API and imports nothing outside its own
// folder but the public plugin types and React, which it renders with in a root
// of its own. The app draws the markdown inside the cells, and shows the JSON.

import { createElement } from "react";
import type { PluginModule } from "@/lib/plugins/types";
import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fa from "./locales/fa.json";
import zh from "./locales/zh.json";
import { mountReact } from "./mountReact";
import { NotebookView } from "./NotebookView";
import styles from "./notebook.css?inline";

const NAMESPACE = "glyph.core.notebook";

const plugin: PluginModule = {
  activate(ctx) {
    for (const [locale, resources] of Object.entries({ en, de, es, fa, zh })) {
      ctx.registerTranslations(locale, NAMESPACE, resources);
    }
    const t = (key: string, values?: Record<string, unknown>) =>
      ctx.i18n.t(`${NAMESPACE}:${key}`, values);
    ctx.ui.addStyles(styles);
    ctx.documents.registerDocumentView({
      id: "notebook",
      extensions: ["ipynb"],
      language: "json",
      title: () => t("title"),
      mount(el, doc, registerCleanup) {
        // React draws a long notebook in slices, so an export could find `el` empty.
        el.setAttribute("aria-busy", "true");
        const handleDrawn = () => el.removeAttribute("aria-busy");
        registerCleanup(handleDrawn);
        const view = createElement(NotebookView, {
          doc,
          t,
          i18n: ctx.i18n,
          mountMarkdown: ctx.markdown.mount,
          onDrawn: handleDrawn,
        });
        mountReact(el, view, registerCleanup);
      },
    });
  },
};

export default plugin;
