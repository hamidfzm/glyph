// The maps core plugin: ```geojson and ```topojson blocks. It reaches the app
// only through the public plugin API, like a community plugin would, and
// imports nothing outside its own folder but the public plugin types and the
// Leaflet and topojson-client packages; no React, no app i18n. Maps draw
// offline unless the user turns the OpenStreetMap basemap on.

import type { PluginModule } from "@/lib/plugins/types";
import { type BasemapSetting, createBasemapSetting } from "./basemap";
import { createMapRenderer, MAPS_NAMESPACE } from "./createMapRenderer";
import { createLeafletLoader } from "./loadLeaflet";
import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fa from "./locales/fa.json";
import zh from "./locales/zh.json";
import { createMapSvg } from "./mapSvg";
import styles from "./maps.css?inline";
import { parseMap } from "./parseMap";
import { createSettingsPanel } from "./settingsPanel";

// The settings still open, oldest first. A reload activates the new instance
// before it deactivates the old one, so a deactivation closes the oldest: with
// only the newest kept, the old instance would close its successor's channel.
const open: BasemapSetting[] = [];

const plugin: PluginModule = {
  activate(ctx) {
    for (const [locale, resources] of Object.entries({ en, de, es, fa, zh })) {
      ctx.registerTranslations(locale, MAPS_NAMESPACE, resources);
    }
    ctx.ui.addStyles(styles);
    const basemap = createBasemapSetting(ctx.settings);
    open.push(basemap);
    const renderer = createMapRenderer(
      ctx.i18n,
      basemap,
      createLeafletLoader((css) => ctx.ui.addStyles(css)),
    );
    const renderStatic = async (code: string) => {
      const drawing = createMapSvg(await parseMap(code), ctx.i18n.t(`${MAPS_NAMESPACE}:label`));
      return `<div class="glyph-map-still">${drawing.outerHTML}</div>`;
    };
    // TopoJSON names itself in the source, so one renderer reads both.
    for (const language of ["geojson", "topojson"]) {
      ctx.markdown.registerFencedRenderer(language, renderer, { renderStatic });
    }
    ctx.ui.addSettingsPanel(createSettingsPanel(ctx.i18n, basemap));
  },
  deactivate() {
    open.shift()?.close();
  },
};

export default plugin;
