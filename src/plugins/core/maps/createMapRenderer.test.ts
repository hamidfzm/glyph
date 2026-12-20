import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Disposer } from "@/lib/plugins/types";
import { type BasemapSetting, createBasemapSetting } from "./basemap";
import { createMapRenderer } from "./createMapRenderer";
import type { Leaflet } from "./loadLeaflet";

// Real Leaflet, in a DOM with no layout: the map's size, and whether the
// reader has reached it, are declared by hand.

const LINE = JSON.stringify({
  type: "LineString",
  coordinates: [
    [0, 0],
    [10, 10],
  ],
});
const POINT = JSON.stringify({ type: "Point", coordinates: [13.4, 52.5] });
const AREA = JSON.stringify({
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0],
    ],
  ],
});

let language: string;
let languageListeners: Set<() => void>;
let cleanups: Disposer[];
const opened: BasemapSetting[] = [];
let resizeObservers: Set<() => void>;
let size: { width: number; height: number };
type ViewListener = (entries: { isIntersecting: boolean }[]) => void;
let viewObservers: Set<ViewListener>;
let isInView: boolean;

const i18n = {
  t: (key: string) => `${language} ${key.replace("glyph.core.maps:", "")}`,
  onLanguageChange(listener: () => void): Disposer {
    languageListeners.add(listener);
    return () => languageListeners.delete(listener);
  },
};

function setup(loadLeaflet: () => Promise<Leaflet> = () => import("leaflet")) {
  const values: Record<string, unknown> = {};
  const basemap = createBasemapSetting({
    get: <T>(key: string) => values[key] as T | undefined,
    set: (key, value) => {
      values[key] = value;
    },
  });
  opened.push(basemap);
  const renderer = createMapRenderer(i18n, basemap, loadLeaflet);
  const el = document.createElement("div");
  document.body.append(el);
  const mount = (code: string) => renderer.mount(el, { code }, (cleanup) => cleanups.push(cleanup));
  return { el, basemap, mount };
}

function fireResize(): void {
  for (const callback of resizeObservers) callback();
}

function scrollIntoView(): void {
  isInView = true;
  for (const callback of Array.from(viewObservers)) callback([{ isIntersecting: true }]);
}

const settled = (el: HTMLElement) =>
  waitFor(() => expect(el.getAttribute("aria-busy")).toBe("false"));

function unmount(): void {
  for (const cleanup of cleanups.splice(0)) cleanup();
}

const livePath = (el: HTMLElement) =>
  el.querySelector(".glyph-map-live path")?.getAttribute("d") ?? "";
const isLive = (el: HTMLElement) => el.querySelector(".leaflet-container:not([hidden])") !== null;
const tiles = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLImageElement>("img"));
const note = (el: HTMLElement) => el.querySelector(".glyph-map-note")?.textContent;

beforeEach(() => {
  language = "en";
  languageListeners = new Set();
  cleanups = [];
  size = { width: 700, height: 400 };
  resizeObservers = new Set();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: () => void) {}
      observe() {
        resizeObservers.add(this.callback);
      }
      disconnect() {
        resizeObservers.delete(this.callback);
      }
    },
  );
  isInView = true;
  viewObservers = new Set();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private callback: ViewListener) {}
      observe() {
        viewObservers.add(this.callback);
        // The real one first reports where its target is, in a task of its own.
        queueMicrotask(() => {
          if (viewObservers.has(this.callback)) this.callback([{ isIntersecting: isInView }]);
        });
      }
      disconnect() {
        viewObservers.delete(this.callback);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => size.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => size.height);
});

afterEach(() => {
  unmount();
  for (const basemap of opened.splice(0)) basemap.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("createMapRenderer", () => {
  it.each([
    ["a line", LINE, "glyph-map-line"],
    ["an area", AREA, "glyph-map-area"],
    ["a point", POINT, "glyph-map-area"],
  ])("draws %s as vectors, busy until it is in", async (_, code, className) => {
    const { el, mount } = setup();
    mount(code);
    expect(el.getAttribute("aria-busy")).toBe("true");
    await settled(el);
    fireResize();
    expect(livePath(el)).toMatch(/^M\d/);
    expect(el.querySelector(".glyph-map-live path")?.classList).toContain(className);
  });

  it("requests nothing while the basemap is off, and says where to turn it on", async () => {
    const { el, mount } = setup();
    mount(AREA);
    await settled(el);
    fireResize();
    expect(el.querySelectorAll("img, image, [src], link")).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
    expect(note(el)).toBe("en basemapHint");
  });

  it("loads OpenStreetMap tiles once the basemap is on, and credits them", async () => {
    const { el, basemap, mount } = setup();
    mount(AREA);
    await settled(el);
    fireResize();
    basemap.set(true);
    expect(tiles(el).length).toBeGreaterThan(0);
    for (const tile of tiles(el)) {
      expect(tile.src).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
    }
    expect(note(el)).toBe("en attribution");
  });

  it("drops the tiles and asks for no more once the basemap is off again", async () => {
    const { el, basemap, mount } = setup();
    basemap.set(true);
    mount(AREA);
    await settled(el);
    fireResize();
    const loading = tiles(el);
    expect(loading.length).toBeGreaterThan(0);

    basemap.set(false);
    expect(tiles(el)).toHaveLength(0);
    // A tile still on its way is cancelled by pointing its image elsewhere.
    for (const tile of loading) expect(tile.src).toMatch(/^data:/);
    const zoomIn = el.querySelector(".leaflet-control-zoom-in") as HTMLElement;
    fireEvent.click(zoomIn);
    expect(tiles(el)).toHaveLength(0);
    expect(note(el)).toBe("en basemapHint");
  });

  it("drops the tiles when the basemap is turned off in another window", async () => {
    const here = setup();
    const there = setup();
    here.basemap.set(true);
    there.basemap.set(true);
    there.mount(AREA);
    await settled(there.el);
    fireResize();
    expect(tiles(there.el).length).toBeGreaterThan(0);

    here.basemap.set(false);
    await vi.waitFor(() => expect(tiles(there.el)).toHaveLength(0));
    expect(note(there.el)).toBe("en basemapHint");
  });

  it("cancels the tiles still loading when the block goes away", async () => {
    const { el, basemap, mount } = setup();
    basemap.set(true);
    mount(AREA);
    await settled(el);
    fireResize();
    const loading = tiles(el);
    expect(loading.length).toBeGreaterThan(0);
    unmount();
    for (const tile of loading) expect(tile.src).toMatch(/^data:/);
  });

  it("builds no live map and asks for no tile while the reader has not reached it", async () => {
    isInView = false;
    const loadLeaflet = vi.fn(() => import("leaflet"));
    const { el, basemap, mount } = setup(loadLeaflet);
    basemap.set(true);
    mount(AREA);
    // An export waits on this, and uses the drawing: a map off screen must not hold it.
    await settled(el);
    fireResize();
    expect(loadLeaflet).toHaveBeenCalled();
    expect(el.querySelector("[class*=leaflet]")).toBeNull();
    expect(tiles(el)).toHaveLength(0);
    expect((el.querySelector(".glyph-map-live") as HTMLElement).hidden).toBe(true);
    expect(el.querySelector(".glyph-map-still path.glyph-map-area")).not.toBeNull();

    // What stands in for it still follows the app.
    expect(note(el)).toBe("en attribution");
    basemap.set(false);
    expect(note(el)).toBe("en basemapHint");
    language = "de";
    for (const listener of languageListeners) listener();
    expect(el.querySelector(".glyph-map-still svg")?.getAttribute("aria-label")).toBe("de label");
    expect(el.querySelector("[class*=leaflet]")).toBeNull();
  });

  it("goes live once the reader reaches it, with the basemap as it is by then", async () => {
    isInView = false;
    const { el, basemap, mount } = setup();
    mount(AREA);
    await settled(el);
    basemap.set(true);
    language = "de";
    expect(isLive(el)).toBe(false);

    scrollIntoView();
    fireResize();
    expect(isLive(el)).toBe(true);
    expect(livePath(el)).toMatch(/^M\d/);
    expect(tiles(el).length).toBeGreaterThan(0);
    expect(el.querySelector(".leaflet-control-zoom-in")?.getAttribute("title")).toBe("de zoomIn");
    expect(note(el)).toBe("de attribution");

    // Reached once, it is built once.
    expect(viewObservers.size).toBe(0);
    basemap.set(false);
    expect(tiles(el)).toHaveLength(0);
  });

  it("waits to be reached again when its slot is given a new source, live or not before", async () => {
    const { el, basemap, mount } = setup();
    basemap.set(true);
    mount(POINT);
    await settled(el);
    fireResize();
    expect(tiles(el).length).toBeGreaterThan(0);

    // The document changed above it: this slot now holds a map further down.
    isInView = false;
    unmount();
    mount(LINE);
    await settled(el);
    fireResize();
    expect(el.querySelector("[class*=leaflet]")).toBeNull();
    expect(tiles(el)).toHaveLength(0);
    expect(el.querySelectorAll("[tabindex]")).toHaveLength(1);

    scrollIntoView();
    fireResize();
    expect(el.querySelectorAll(".leaflet-container")).toHaveLength(1);
    expect(el.querySelector(".glyph-map-live .glyph-map-line")).not.toBeNull();
    expect(tiles(el).length).toBeGreaterThan(0);
  });

  it("asks for no tile when the basemap went off before the reader reached it", async () => {
    isInView = false;
    const { el, basemap, mount } = setup();
    basemap.set(true);
    mount(AREA);
    await settled(el);
    expect(isLive(el)).toBe(false);
    basemap.set(false);

    scrollIntoView();
    fireResize();
    expect(isLive(el)).toBe(true);
    expect(tiles(el)).toHaveLength(0);
    expect(note(el)).toBe("en basemapHint");
  });

  it("never goes live when the block goes away before the reader reaches it", async () => {
    isInView = false;
    const { el, basemap, mount } = setup();
    basemap.set(true);
    mount(AREA);
    await settled(el);
    const watching = Array.from(viewObservers);
    expect(watching).toHaveLength(1);

    unmount();
    expect(viewObservers.size).toBe(0);
    expect(languageListeners.size).toBe(0);
    // A report already on its way when the block went.
    for (const callback of watching) callback([{ isIntersecting: true }]);
    expect(el.querySelector("[class*=leaflet]")).toBeNull();
    expect(tiles(el)).toHaveLength(0);
    basemap.set(false);
    expect(note(el)).toBe("en attribution");
  });

  it("goes live when the Tab key reaches it out of view, and hands the keyboard to the map", async () => {
    isInView = false;
    const { el, basemap, mount } = setup();
    basemap.set(true);
    mount(AREA);
    await settled(el);
    // The one stop is the app's own part, not the drawing an export keeps.
    const stops = Array.from(el.querySelectorAll<HTMLElement>("[tabindex]"));
    expect(stops).toHaveLength(1);
    expect(stops[0].matches("[data-export-ignore]")).toBe(true);
    expect(stops[0].closest(".glyph-map-still")).toBeNull();
    expect(tiles(el)).toHaveLength(0);
    const watching = Array.from(viewObservers);
    // The map is told of the focus by its own listener, whatever the page says has it.
    const active = vi.spyOn(document, "activeElement", "get").mockReturnValue(document.body);

    stops[0].focus();
    active.mockRestore();
    fireResize();
    const live = el.querySelector(".glyph-map-live") as HTMLElement;
    expect(isLive(el)).toBe(true);
    expect(document.activeElement).toBe(live);
    expect(tiles(el).length).toBeGreaterThan(0);
    expect(viewObservers.size).toBe(0);
    // A scroll report already on its way builds no second map.
    for (const callback of watching) callback([{ isIntersecting: true }]);
    expect(el.querySelectorAll(".leaflet-control-zoom")).toHaveLength(1);

    // The map heard the focus: the arrow keys now pan it.
    const pane = el.querySelector(".leaflet-map-pane") as HTMLElement;
    const before = pane.style.cssText;
    fireEvent.keyDown(document, { keyCode: 39 });
    await waitFor(() => expect(pane.style.cssText).not.toBe(before));
  });

  it("has no tab stop of its own left once it is live, and takes no focus when scrolled to", async () => {
    isInView = false;
    const { el, mount } = setup();
    mount(AREA);
    await settled(el);
    const stop = el.querySelector(".glyph-map-tab-stop") as HTMLElement;
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();

    scrollIntoView();
    expect(isLive(el)).toBe(true);
    expect(document.activeElement).toBe(elsewhere);
    expect(el.querySelector(".glyph-map-tab-stop")).toBeNull();
    // What is left to focus is the live map and its buttons.
    expect(el.querySelectorAll("[tabindex]:not(.leaflet-container)")).toHaveLength(0);
    // A focus event already on its way builds no second map.
    fireEvent.focus(stop);
    expect(el.querySelectorAll(".leaflet-control-zoom")).toHaveLength(1);
  });

  it("never goes live when the block goes away before the Tab key reaches it", async () => {
    isInView = false;
    const { el, basemap, mount } = setup();
    basemap.set(true);
    mount(AREA);
    await settled(el);
    const stop = el.querySelector(".glyph-map-tab-stop") as HTMLElement;

    unmount();
    expect(el.querySelector("[tabindex]")).toBeNull();
    fireEvent.focus(stop);
    expect(el.querySelector("[class*=leaflet]")).toBeNull();
    expect(tiles(el)).toHaveLength(0);
  });

  it("takes focus on a click without scrolling the document to the map", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    const { el, mount } = setup();
    mount(AREA);
    await settled(el);
    fireResize();
    const live = el.querySelector(".glyph-map-live") as HTMLElement;
    fireEvent.mouseDown(live);
    expect(focus).toHaveBeenCalled();
    for (const [options] of focus.mock.calls) expect(options).toEqual({ preventScroll: true });
    expect(focus.mock.contexts).toContain(live);
  });

  it("keeps the webview's own menu away from a right-click on its buttons", async () => {
    const { el, mount } = setup();
    mount(AREA);
    await settled(el);
    for (const selector of [".leaflet-control-zoom-in", ".glyph-map-live"]) {
      const target = el.querySelector(selector) as HTMLElement;
      // fireEvent returns false when the default was prevented.
      expect(fireEvent.contextMenu(target), selector).toBe(false);
    }
  });

  it("keeps a press, a click and a double-click on the map from what is around it", async () => {
    const { el, mount } = setup();
    mount(AREA);
    await settled(el);
    fireResize();
    const live = el.querySelector(".glyph-map-live") as HTMLElement;
    const zoomIn = el.querySelector(".leaflet-control-zoom-in") as HTMLElement;
    const heard: string[] = [];
    const types = ["pointerdown", "mousedown", "click", "dblclick"];
    for (const type of types) document.body.addEventListener(type, () => heard.push(type));

    for (const target of [live, zoomIn]) {
      for (const type of types) fireEvent(target, new MouseEvent(type, { bubbles: true }));
    }
    expect(heard).toEqual([]);
    // A mouse's back button on the map's body is the app's.
    fireEvent(live, new MouseEvent("mousedown", { bubbles: true, button: 3 }));
    expect(heard.splice(0)).toEqual(["mousedown"]);
    // The note below the map is ordinary text of the page.
    fireEvent.click(el.querySelector(".glyph-map-note") as HTMLElement);
    expect(heard).toEqual(["click"]);
  });

  it("keeps one tile layer however often the basemap is switched", async () => {
    const { el, basemap, mount } = setup();
    mount(AREA);
    await settled(el);
    fireResize();
    for (const on of [true, true, false, true]) basemap.set(on);
    expect(el.querySelectorAll(".leaflet-tile-pane .leaflet-layer")).toHaveLength(1);
  });

  it("reads the basemap as it is when the map is drawn, not when it was asked for", async () => {
    let finishLoading: (leaflet: Leaflet) => void = () => {};
    const loading = new Promise<Leaflet>((resolve) => {
      finishLoading = resolve;
    });
    const { el, basemap, mount } = setup(() => loading);
    mount(AREA);
    basemap.set(true);
    finishLoading(await import("leaflet"));
    await settled(el);
    fireResize();
    expect(tiles(el).length).toBeGreaterThan(0);
  });

  it("draws nothing a feature's properties say", async () => {
    const { el, mount } = setup();
    const properties = { name: '<img src="x" onerror="alert(1)">', title: "Secret plan" };
    mount(JSON.stringify({ type: "Feature", properties, geometry: JSON.parse(POINT) }));
    await settled(el);
    fireResize();
    expect(el.querySelector(".glyph-map-live path")).not.toBeNull();
    expect(el.querySelector("img")).toBeNull();
    expect(el.innerHTML).not.toContain("Secret plan");
    expect(el.innerHTML).not.toContain("onerror");
  });

  it("waits for a size before fitting the view, and keeps the view on later ones", async () => {
    size = { width: 0, height: 0 };
    const { el, mount } = setup();
    mount(AREA);
    await settled(el);
    fireResize();
    expect(livePath(el)).toBe("");

    size = { width: 700, height: 400 };
    fireResize();
    const fitted = livePath(el);
    expect(fitted).toMatch(/^M\d/);

    // Print hides the map for a moment.
    size = { width: 0, height: 0 };
    fireResize();
    size = { width: 700, height: 400 };
    fireResize();
    expect(livePath(el)).toBe(fitted);
  });

  it("takes in a new size without fitting the view again", async () => {
    const { el, mount } = setup();
    mount(AREA);
    await settled(el);
    fireResize();
    const zoom = el.querySelector(".leaflet-map-pane") as HTMLElement;
    const before = zoom.style.cssText;
    size = { width: 500, height: 400 };
    fireResize();
    expect(zoom.style.cssText).not.toBe(before);
  });

  it.each([
    ["text that is not JSON", "<b>not json</b>"],
    ["GeoJSON with a broken part", '{"type":"Point","coordinates":[0]}'],
    ["nothing", ""],
  ])("shows the source as text for %s, loading no map code", async (_, code) => {
    const loadLeaflet = vi.fn();
    const { el, mount } = setup(loadLeaflet);
    mount(code);
    await settled(el);
    expect(el.querySelector("pre code")?.textContent).toBe(code);
    expect(el.querySelector("b, .glyph-map")).toBeNull();
    expect(loadLeaflet).not.toHaveBeenCalled();
  });

  it("shows the source when the map code fails to load", async () => {
    const { el, mount } = setup(() => Promise.reject(new Error("chunk failed")));
    mount(POINT);
    await settled(el);
    expect(el.querySelector("pre code")?.textContent).toBe(POINT);
  });

  it("never draws for a block that went away while the map code loaded", async () => {
    let finishLoading: (leaflet: Leaflet) => void = () => {};
    const loading = new Promise<Leaflet>((resolve) => {
      finishLoading = resolve;
    });
    const loadLeaflet = vi.fn(() => loading);
    const { el, mount } = setup(loadLeaflet);
    mount(POINT);
    await waitFor(() => expect(loadLeaflet).toHaveBeenCalled());
    unmount();
    expect(el.hasAttribute("aria-busy")).toBe(false);
    finishLoading(await import("leaflet"));
    await new Promise((resolve) => setTimeout(resolve));
    expect(el.childElementCount).toBe(0);
    expect(el.hasAttribute("aria-busy")).toBe(false);
  });

  it("loads no map code for a block that went away before its source was read", async () => {
    const loadLeaflet = vi.fn(() => import("leaflet"));
    const { el, mount } = setup(loadLeaflet);
    mount(POINT);
    unmount();
    await new Promise((resolve) => setTimeout(resolve));
    expect(loadLeaflet).not.toHaveBeenCalled();
    expect(el.childElementCount).toBe(0);
  });

  it("leaves a block that went away alone when its source turns out broken", async () => {
    const { el, mount } = setup();
    mount("broken");
    unmount();
    await new Promise((resolve) => setTimeout(resolve));
    expect(el.childElementCount).toBe(0);
  });

  it("draws only the newer source when an older load finishes after a remount", async () => {
    let finishFirst: (leaflet: Leaflet) => void = () => {};
    const first = new Promise<Leaflet>((resolve) => {
      finishFirst = resolve;
    });
    const loadLeaflet = vi
      .fn<() => Promise<Leaflet>>()
      .mockReturnValueOnce(first)
      .mockImplementation(() => import("leaflet"));
    const { el, mount } = setup(loadLeaflet);
    mount(POINT);
    await waitFor(() => expect(loadLeaflet).toHaveBeenCalledTimes(1));
    unmount();
    mount(LINE);
    await settled(el);
    finishFirst(await import("leaflet"));
    await new Promise((resolve) => setTimeout(resolve));
    fireResize();
    expect(el.querySelectorAll(".glyph-map")).toHaveLength(1);
    expect(el.querySelectorAll(".glyph-map-live path")).toHaveLength(1);
    expect(el.querySelector(".glyph-map-live .glyph-map-line")).not.toBeNull();
  });

  it("goes from a map to its source and back as the source is edited", async () => {
    const { el, mount } = setup();
    mount(POINT);
    await settled(el);
    unmount();
    mount(POINT.slice(0, -1));
    await settled(el);
    expect(el.querySelector(".glyph-map")).toBeNull();
    expect(el.querySelector("pre code")?.textContent).toBe(POINT.slice(0, -1));
    unmount();
    mount(POINT);
    await settled(el);
    expect(el.querySelector("pre")).toBeNull();
    expect(el.querySelectorAll(".glyph-map")).toHaveLength(1);
  });

  it("draws the new source in place of the old one on a remount", async () => {
    const { el, mount } = setup();
    mount(POINT);
    await settled(el);
    unmount();
    mount(LINE);
    await settled(el);
    fireResize();
    expect(el.querySelectorAll(".glyph-map")).toHaveLength(1);
    expect(el.querySelectorAll(".glyph-map-live path")).toHaveLength(1);
    expect(el.querySelector(".glyph-map-live .glyph-map-line")).not.toBeNull();
  });

  it("follows the app's language", async () => {
    const { el, mount } = setup();
    mount(POINT);
    await settled(el);
    const labels = () => [
      el.querySelector(".glyph-map-live")?.getAttribute("aria-label"),
      el.querySelector(".glyph-map-still svg")?.getAttribute("aria-label"),
      el.querySelector(".leaflet-control-zoom-in")?.getAttribute("title"),
      el.querySelector(".leaflet-control-zoom-out")?.getAttribute("title"),
      note(el),
    ];
    expect(labels()).toEqual(["en label", "en label", "en zoomIn", "en zoomOut", "en basemapHint"]);
    language = "de";
    for (const listener of languageListeners) listener();
    expect(labels()).toEqual(["de label", "de label", "de zoomIn", "de zoomOut", "de basemapHint"]);
    expect(el.querySelectorAll(".leaflet-control-zoom")).toHaveLength(1);
  });

  it("stops listening once unmounted", async () => {
    const { el, basemap, mount } = setup();
    mount(AREA);
    await settled(el);
    fireResize();
    unmount();
    expect(languageListeners.size).toBe(0);
    expect(resizeObservers.size).toBe(0);
    expect(viewObservers.size).toBe(0);
    basemap.set(true);
    expect(tiles(el)).toHaveLength(0);
  });
});
