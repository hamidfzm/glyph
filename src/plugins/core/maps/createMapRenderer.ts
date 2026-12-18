import type { FencedRendererMount, I18nApi } from "@/lib/plugins/types";
import type { BasemapSetting } from "./basemap";
import { createLiveMap, type LiveMap } from "./liveMap";
import type { Leaflet } from "./loadLeaflet";
import { createMapSvg } from "./mapSvg";
import { parseMap } from "./parseMap";

export const MAPS_NAMESPACE = "glyph.core.maps";

function sourceBlock(code: string): HTMLElement {
  const pre = document.createElement("pre");
  const source = document.createElement("code");
  source.textContent = code;
  pre.append(source);
  return pre;
}

/** Draws ```geojson and ```topojson blocks as maps, through the public plugin API. */
export function createMapRenderer(
  i18n: I18nApi,
  basemap: BasemapSetting,
  loadLeaflet: () => Promise<Leaflet>,
): FencedRendererMount {
  const t = (key: string) => i18n.t(`${MAPS_NAMESPACE}:${key}`);

  return {
    mount(el, { code }, registerCleanup) {
      let isDisposed = false;

      const render = async () => {
        const shapes = await parseMap(code);
        // A block that is already gone must not be what loads the map code.
        if (isDisposed) return;
        const leaflet = await loadLeaflet();
        if (isDisposed) return;

        // An edit to the source mounts the block again, over its last output.
        const wasLive = el.querySelector(".glyph-map-live:not([hidden])") !== null;
        const figure = document.createElement("div");
        figure.className = "glyph-map";
        // A file or a page cannot run the live map, so an export strips it and
        // what goes with it. The drawing beside it then shows, as it does here
        // until the live map is made.
        const live = document.createElement("div");
        live.className = "glyph-map-live";
        live.dir = "ltr";
        live.hidden = true;
        live.setAttribute("role", "region");
        live.setAttribute("data-export-ignore", "");
        const still = document.createElement("div");
        still.className = "glyph-map-still";
        const drawing = createMapSvg(shapes, t("label"));
        still.append(drawing);
        const note = document.createElement("div");
        note.className = "glyph-map-note";
        // In the app's language, whatever the document's direction.
        note.dir = "auto";
        note.setAttribute("data-export-ignore", "");
        figure.append(live, still, note);
        el.replaceChildren(figure);

        let map: LiveMap | null = null;
        const applyNote = () => {
          note.textContent = t(basemap.isOn() ? "attribution" : "basemapHint");
        };
        const applyLabels = () => {
          live.setAttribute("aria-label", t("label"));
          drawing.setAttribute("aria-label", t("label"));
          map?.setZoomTitles({ zoomInTitle: t("zoomIn"), zoomOutTitle: t("zoomOut") });
          applyNote();
        };
        const applyBasemap = () => {
          map?.setBasemap(basemap.isOn());
          applyNote();
        };
        applyLabels();
        registerCleanup(i18n.onLanguageChange(applyLabels));
        registerCleanup(basemap.onChange(applyBasemap));

        const goLive = () => {
          map = createLiveMap(leaflet, live, shapes);
          applyLabels();
          applyBasemap();
          live.hidden = false;
        };
        // A live map is slow to build, and with the basemap on it names its
        // area to the tile server, so a map waits for the reader to reach it.
        // It then stays live: one scrolled past is not taken down again, and
        // one being edited comes back live at once, not a frame later.
        const inView = new IntersectionObserver((entries) => {
          // A report can be on its way when the block goes.
          if (isDisposed || !entries.some((entry) => entry.isIntersecting)) return;
          inView.disconnect();
          goLive();
        });
        if (wasLive) goLive();
        else inView.observe(figure);
        registerCleanup(() => {
          inView.disconnect();
          map?.remove();
        });
      };

      registerCleanup(() => {
        isDisposed = true;
        el.removeAttribute("aria-busy");
      });
      // Exports wait for this to clear.
      el.setAttribute("aria-busy", "true");
      render()
        .catch(() => {
          if (!isDisposed) el.replaceChildren(sourceBlock(code));
        })
        .finally(() => {
          if (!isDisposed) el.setAttribute("aria-busy", "false");
        });
    },
  };
}
