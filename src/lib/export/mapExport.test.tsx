// @vitest-environment jsdom
// Maps through the real plugin, host and export paths, sanitizer included (the
// real DOMPurify needs jsdom: under happy-dom it drops the <svg>).
import { cleanup, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodeBlockComponent } from "@/components/markdown/CodeBlockComponent";
import { PluginsContext, type PluginsContextValue } from "@/contexts/PluginsContext";
import { CORE_PLUGINS, coreInstalledPlugin } from "@/lib/plugins/corePlugins";
import { createPluginHost, type PluginHost } from "@/lib/plugins/host";
import { mountDocumentBody } from "@/test/mountDocumentBody";
import { preloadCorePlugins } from "@/test/preloadCorePlugins";
import { captureResizeObserver, stubViewport } from "@/test/scrollMetrics";
import { swapDiagramsLight } from "./lightDiagrams";
import { type PrepareOptions, prepareContent } from "./prepareContent";
import { inlineStaticRenders } from "./site/staticInline";

vi.mock("html2canvas", () => ({ default: vi.fn() }));

preloadCorePlugins("maps");

const SOURCE = '{"type":"LineString","coordinates":[[0,0],[10,10]]}';
const PAPER_ACCENT = "#2f4fe0";

let host: PluginHost;

/** Put a map on screen with the basemap on, the case with most to leave out. */
async function showMap(code = SOURCE, around: (map: ReactNode) => ReactNode = (map) => map) {
  const settings = {
    load: async () => ({ basemap: true }),
    save: vi.fn(),
  };
  host = createPluginHost(vi.fn(), undefined, undefined, settings);
  const maps = CORE_PLUGINS.find((core) => core.settingsKey === "maps");
  if (!maps) throw new Error("maps core plugin missing");
  await host.load(coreInstalledPlugin(maps), maps.load);
  const { container } = render(
    <PluginsContext.Provider value={host as unknown as PluginsContextValue}>
      {around(
        <CodeBlockComponent>
          <code className="language-geojson">{code}</code>
        </CodeBlockComponent>,
      )}
    </PluginsContext.Provider>,
    { container: mountDocumentBody() },
  );
  await waitFor(() => expect(container.querySelector('[aria-busy="false"]')).not.toBeNull());
  fireResize();
  return container;
}

async function exported(options: Partial<PrepareOptions>): Promise<Document> {
  const prepared = await prepareContent({ entries: [], includeToc: false, ...options });
  return new DOMParser().parseFromString(prepared?.html ?? "", "text/html");
}

let fireResize: () => void;

beforeEach(() => {
  fireResize = captureResizeObserver();
  stubViewport(true);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
});

afterEach(() => {
  // Off screen first: an unload while the block shows is a React update.
  cleanup();
  host.unloadAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("a map in an export", () => {
  it.each<[string, Partial<PrepareOptions>]>([
    ["HTML", { diagramThemes: ["light", "dark"] }],
    ["EPUB", { diagramThemes: ["light"] }],
    ["a plugin's exporter", {}],
    ["PDF", { pdf: true }],
  ])("is one still drawing in %s, with no tile or control", async (_, options) => {
    const body = await showMap();
    expect(body.querySelectorAll("img.leaflet-tile").length).toBeGreaterThan(0);

    const doc = await exported(options);
    expect(doc.querySelectorAll("svg")).toHaveLength(1);
    expect(doc.querySelector(".glyph-map-still .glyph-map-line")).not.toBeNull();
    expect(doc.querySelector("img, a, [class*=leaflet], .glyph-map-live, .glyph-map-note")).toBe(
      null,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("is the same still drawing while the reader has not reached it, in a file and on paper", async () => {
    stubViewport(false);
    const body = await showMap();
    expect(body.querySelector("[class*=leaflet]")).toBeNull();

    for (const options of [{ diagramThemes: ["light", "dark"] }, { pdf: true }]) {
      const doc = await exported(options as Partial<PrepareOptions>);
      expect(doc.querySelectorAll("svg")).toHaveLength(1);
      expect(doc.querySelector(".glyph-map-still .glyph-map-line")).not.toBeNull();
      expect(doc.querySelector("[hidden], .glyph-map-live, .glyph-map-note")).toBeNull();
    }

    const restore = await swapDiagramsLight(document);
    const printed = body.querySelector("[data-fenced-language] > div:last-child");
    expect(printed?.querySelector(".glyph-map-line")?.getAttribute("stroke")).toBe(PAPER_ACCENT);
    restore();
    expect(body.querySelectorAll(".glyph-map-still")).toHaveLength(1);
    expect(body.querySelector<HTMLElement>(".glyph-map-live")?.hidden).toBe(true);
  });

  it.each<[string, Partial<PrepareOptions>]>([
    ["HTML", { diagramThemes: ["light", "dark"] }],
    ["EPUB", { diagramThemes: ["light"] }],
    ["a plugin's exporter", {}],
    ["PDF", { pdf: true }],
  ])("leaves the tab stop of a map the reader has not reached out of %s", async (_, options) => {
    stubViewport(false);
    const body = await showMap();
    expect(body.querySelectorAll("[tabindex]")).toHaveLength(1);

    const doc = await exported(options);
    expect(doc.querySelector(".glyph-map-still .glyph-map-line")).not.toBeNull();
    expect(doc.querySelector("[tabindex], [data-export-ignore]")).toBeNull();
    // The drawing itself was never the stop, so nothing is left to strip from it.
    expect(doc.querySelector(".glyph-map-still")?.attributes).toHaveLength(1);
  });

  it("is swapped for a still drawing in its own colors for a print from the dark theme, and live again after", async () => {
    const body = await showMap();
    const restore = await swapDiagramsLight(document);
    const slot = body.querySelector<HTMLElement>("[data-fenced-language] > div");
    expect(slot?.style.display).toBe("none");
    const printed = body.querySelector("[data-fenced-language] > div:last-child");
    expect(printed?.querySelector(".glyph-map-line")?.getAttribute("stroke")).toBe(PAPER_ACCENT);

    restore();
    expect(slot?.style.display).toBe("");
    expect(body.querySelectorAll(".glyph-map-still")).toHaveLength(1);
  });

  it("is a still drawing, with no control or tile, inside a list the PDF captures as an image", async () => {
    const { default: html2canvas } = await import("html2canvas");
    const capture = vi.mocked(html2canvas).mockResolvedValue({
      width: 2,
      height: 2,
      toDataURL: () => "data:image/png;base64,LIST",
    } as HTMLCanvasElement);
    // Right-to-left text beside the map is what makes the PDF capture the list.
    const body = await showMap(SOURCE, (map) => (
      <ul>
        <li>
          {"\u0646\u0642\u0634\u0647"}
          {map}
        </li>
      </ul>
    ));
    const doc = await exported({ pdf: true });
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,LIST");

    const [, options] = capture.mock.lastCall as [
      HTMLElement,
      { ignoreElements: (el: Element) => boolean },
    ];
    const ignored = (selector: string) =>
      options.ignoreElements(body.querySelector(selector) as Element);
    expect(ignored(".glyph-map-live")).toBe(true);
    expect(ignored(".glyph-map-note")).toBe(true);
    expect(ignored(".glyph-map-still")).toBe(false);
  });

  it("is a still drawing on an exported website, and its source when broken", async () => {
    await showMap();
    const page = (code: string) =>
      inlineStaticRenders(`<pre><code class="language-topojson">${code}</code></pre>`);
    expect(await page(SOURCE)).toContain("glyph-map-line");
    expect(await page("broken")).toContain('<code class="language-topojson">broken</code>');
  });

  it("is its source in every export when the source is broken", async () => {
    await showMap("broken");
    for (const options of [{}, { pdf: true }]) {
      const doc = await exported(options);
      expect(doc.querySelector("pre code")?.textContent).toBe("broken");
    }
  });
});
