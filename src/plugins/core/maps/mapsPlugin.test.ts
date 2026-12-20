import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GlyphPluginContext } from "@/lib/plugins/types";
import plugin from "./mapsPlugin";

vi.mock("leaflet", () => {
  throw new Error("Leaflet loaded without a map");
});

const POINT = '{"type":"Point","coordinates":[0,0]}';

async function activate() {
  const ctx = {
    registerTranslations: vi.fn(),
    ui: { addStyles: vi.fn(), addSettingsPanel: vi.fn() },
    markdown: { registerFencedRenderer: vi.fn() },
    settings: { get: vi.fn(), set: vi.fn() },
    i18n: { t: (key: string) => key, onLanguageChange: vi.fn() },
  };
  await plugin.activate(ctx as unknown as GlyphPluginContext);
  return ctx;
}

afterEach(() => plugin.deactivate?.());

describe("Maps core plugin", () => {
  it("renders geojson and topojson blocks, with a switch in its settings", async () => {
    const ctx = await activate();
    const registered = ctx.markdown.registerFencedRenderer.mock.calls;
    expect(registered.map(([language]) => language)).toEqual(["geojson", "topojson"]);
    expect(ctx.ui.addSettingsPanel).toHaveBeenCalledTimes(1);
    expect(ctx.ui.addStyles).toHaveBeenCalledTimes(1);
  });

  it("draws a still map for print, PDF and the website without loading Leaflet", async () => {
    const ctx = await activate();
    const { renderStatic } = ctx.markdown.registerFencedRenderer.mock.calls[0][2];
    const markup = await renderStatic(POINT);
    expect(markup).toContain('aria-label="glyph.core.maps:label"');
    expect(markup).toContain("<circle");
    // Their own colors, and outside the map block whose styles would put the
    // theme's, dark ones included, over them.
    expect(markup).toContain('stroke="#2f4fe0"');
    expect(markup).not.toMatch(/class="glyph-map(?:-live)?"/);
  });

  it("fails the still map for a broken source, so the host keeps the source", async () => {
    const ctx = await activate();
    const { renderStatic } = ctx.markdown.registerFencedRenderer.mock.calls[0][2];
    await expect(renderStatic("broken")).rejects.toThrow();
  });

  it("stops hearing from other windows once it is turned off", async () => {
    const ctx = await activate();
    const panel = ctx.ui.addSettingsPanel.mock.calls[0][0];
    const el = document.createElement("div");
    panel.mount(el, () => {});
    const checkbox = el.querySelector("input") as HTMLInputElement;
    const other = new BroadcastChannel("glyph.core.maps:basemap");
    try {
      checkbox.click();
      other.postMessage(false);
      await vi.waitFor(() => expect(checkbox.checked).toBe(false));

      checkbox.click();
      plugin.deactivate?.();
      other.postMessage(false);
      // The message has nowhere to land; give it the time the first one took.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(checkbox.checked).toBe(true);
    } finally {
      other.close();
    }
  });

  it("prints the still drawing in place of the live map, in any theme", () => {
    // Vitest does not process CSS, so the print rules are read as text.
    const css = readFileSync("src/plugins/core/maps/maps.css", "utf8").replace(/\s+/g, " ");
    const print = css.slice(css.indexOf("@media print"));
    expect(print).toContain(
      ".glyph-map-tab-stop, .glyph-map-live, .glyph-map-note { display: none; }",
    );
    expect(print).toContain(".glyph-map-live + .glyph-map-still { display: block; }");
  });

  it("ships every string in all five locales", async () => {
    const ctx = await activate();
    const calls = ctx.registerTranslations.mock.calls;
    expect(calls.map(([locale]) => locale)).toEqual(["en", "de", "es", "fa", "zh"]);
    const keySets = calls.map(([, , resources]) => Object.keys(resources).sort());
    for (const keys of keySets) expect(keys).toEqual(keySets[0]);
  });
});
