import type { Control, LatLngTuple, Path, TileLayer } from "leaflet";
import type { Leaflet } from "./loadLeaflet";
import { MAX_START_ZOOM } from "./mapSvg";
import type { MapShape, Position } from "./parseMap";

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
// The deepest zoom the tile server has.
const MAX_ZOOM = 19;

export interface ZoomTitles {
  zoomInTitle: string;
  zoomOutTitle: string;
}

export interface LiveMap {
  /** Start or stop loading OpenStreetMap tiles behind the shapes. */
  setBasemap(on: boolean): void;
  setZoomTitles(titles: ZoomTitles): void;
  /** Give the map the keyboard, scrolled into view as the Tab key leaves it. */
  focus(): void;
  remove(): void;
}

const toLatLng = ([lng, lat]: Position): LatLngTuple => [lat, lng];

function toLayer(leaflet: Leaflet, shape: MapShape): Path {
  if (shape.kind === "point") {
    const options = { className: "glyph-map-area", radius: 6, weight: 2, interactive: false };
    return leaflet.circleMarker(toLatLng(shape.at), options);
  }
  if (shape.kind === "line") {
    const options = { className: "glyph-map-line", weight: 2, interactive: false };
    return leaflet.polyline(shape.path.map(toLatLng), options);
  }
  const options = { className: "glyph-map-area", weight: 2, interactive: false };
  return leaflet.polygon(
    shape.rings.map((ring) => ring.map(toLatLng)),
    options,
  );
}

/** Draws `shapes` into `el` as a map the reader can pan and zoom. */
export function createLiveMap(leaflet: Leaflet, el: HTMLElement, shapes: MapShape[]): LiveMap {
  // Leaflet focuses the map on every click and puts only the window's scroll
  // back. The document scrolls inside the window, so a click on a map half in
  // view would jump it under the pointer.
  el.focus = () => HTMLElement.prototype.focus.call(el, { preventScroll: true });
  // Leaflet keeps a right-click on its buttons from reaching the app, which is
  // what would have kept the webview's own menu away. Prevented over the whole
  // map: the app's menu, of text to copy and links to open, has nothing for it.
  el.addEventListener("contextmenu", (event) => event.preventDefault(), { capture: true });
  // A press, a click or a double-click on the map is the map's. Around it, a
  // canvas card would move with a drag and open for editing on a double-click,
  // and a link preview would open its note on a click. Only the main button:
  // the app goes back and forward on a mouse's side buttons.
  for (const type of ["pointerdown", "mousedown", "click", "dblclick"]) {
    el.addEventListener(type, (event) => {
      if ((event as MouseEvent).button === 0) event.stopPropagation();
    });
  }
  const map = leaflet.map(el, {
    attributionControl: false,
    zoomControl: false,
    maxZoom: MAX_ZOOM,
    // The wheel, and one finger on a phone or a tablet, keep scrolling the document.
    scrollWheelZoom: false,
    dragging: !leaflet.Browser.mobile,
    // A flick would carry the shapes off a map with nothing else to go by.
    inertia: false,
  });
  const drawing = leaflet.featureGroup(shapes.map((shape) => toLayer(leaflet, shape))).addTo(map);
  let zoomControl: Control.Zoom | null = null;
  let tiles: TileLayer | null = null;

  // Leaflet cannot fit a view into a box with no size, which the map has until
  // it is shown, so the first fit waits for one.
  let isFitted = false;
  const resizeObserver = new ResizeObserver(() => {
    if (el.clientWidth === 0 || el.clientHeight === 0) return;
    if (isFitted) {
      map.invalidateSize();
      return;
    }
    isFitted = true;
    map.fitBounds(drawing.getBounds(), {
      padding: [24, 24],
      maxZoom: MAX_START_ZOOM,
      animate: false,
    });
  });
  resizeObserver.observe(el);

  return {
    setBasemap(on) {
      // Removing the layer also cancels the tiles still loading.
      tiles?.remove();
      tiles = on ? leaflet.tileLayer(TILE_URL, { maxZoom: MAX_ZOOM }).addTo(map) : null;
    },
    setZoomTitles(titles) {
      zoomControl?.remove();
      zoomControl = leaflet.control.zoom(titles).addTo(map);
    },
    focus() {
      // Past the override above, which is for a click.
      HTMLElement.prototype.focus.call(el);
    },
    remove() {
      resizeObserver.disconnect();
      map.remove();
    },
  };
}
