import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { build } from "vite";
import { ORIGIN, runCspProbe, shippedCsp } from "./cspPage";

// Smoke test for the maps plugin's own renderer under the CSP read from
// tauri.conf.json, with a real layout and real requests. The map engine
// positions everything with inline styles and loads its basemap as plain
// images from another host, and the unit tests have neither a layout, a CSP
// nor a network: there a blank map, or a tile requested with the basemap off,
// would pass. Tile requests are answered here, never sent.

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const TILE_HOST = "https://tile.openstreetmap.org";
// A 1x1 transparent PNG.
const TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const LINE = JSON.stringify({
  type: "LineString",
  coordinates: [
    [6.14, 46.2],
    [6.63, 46.51],
    [6.91, 46.43],
  ],
});

// The plugin's renderer, wired the way its entry wires it, behind the host
// pieces a page without the app has to stand in for.
const PROBE_ID = "virtual:map-probe";
const PROBE = `
import { createBasemapSetting } from "@/plugins/core/maps/basemap";
import { createMapRenderer } from "@/plugins/core/maps/createMapRenderer";
import { createLeafletLoader } from "@/plugins/core/maps/loadLeaflet";
import styles from "@/plugins/core/maps/maps.css?inline";

const addStyles = (css) => {
  const sheet = document.createElement("style");
  sheet.textContent = css;
  document.head.append(sheet);
  return () => sheet.remove();
};
addStyles(styles);
const stored = {};
const basemap = createBasemapSetting({
  get: (key) => stored[key],
  set: (key, value) => {
    stored[key] = value;
  },
});
const i18n = { t: (key) => key, onLanguageChange: () => () => {} };
const renderer = createMapRenderer(i18n, basemap, createLeafletLoader(addStyles));
window.mapProbe = {
  setBasemap: (on) => basemap.set(on),
  mount(code) {
    const el = document.createElement("div");
    document.querySelector(".markdown-body").append(el);
    renderer.mount(el, { code }, () => {});
  },
};
document.title = "PROBE_READY";
`;

let probeJs: string;

test.beforeAll(async () => {
  const built = await build({
    configFile: false,
    logLevel: "silent",
    root: ROOT,
    resolve: { alias: { "@": path.join(ROOT, "src") } },
    plugins: [
      {
        name: "map-probe",
        resolveId: (id) => (id === PROBE_ID ? `\0${PROBE_ID}` : null),
        load: (id) => (id === `\0${PROBE_ID}` ? PROBE : null),
      },
    ],
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input: PROBE_ID,
        output: { format: "es", inlineDynamicImports: true },
      },
    },
  });
  const outputs = Array.isArray(built) ? built : [built];
  const chunks = outputs.flatMap((result) => ("output" in result ? result.output : []));
  const entry = chunks.find((chunk) => chunk.type === "chunk");
  if (entry?.type !== "chunk") throw new Error("the map probe did not build");
  probeJs = entry.code;
});

interface MapProbe {
  setBasemap(on: boolean): void;
  mount(code: string): void;
}

const probe = (page: Page, run: (probe: MapProbe) => void) =>
  page.evaluate(
    (source) =>
      new Function("probe", `(${source})(probe)`)(
        (window as never as { mapProbe: MapProbe }).mapProbe,
      ),
    run.toString(),
  );

/** Open the probe page under `csp` with one map mounted, counting what it requests. */
async function openMap(page: Page, csp: string) {
  const tileRequests: string[] = [];
  const elsewhere: string[] = [];
  await page.route(`${TILE_HOST}/**`, (route) => {
    tileRequests.push(route.request().url());
    return route.fulfill({ contentType: "image/png", body: TILE });
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    // By origin, not prefix: `https://tile.openstreetmap.org.example` begins like the tile host.
    const isOurs = url.protocol === "data:" || url.origin === ORIGIN || url.origin === TILE_HOST;
    if (!isOurs) elsewhere.push(url.href);
  });
  await runCspProbe(page, {
    csp,
    runJs: 'import "/probe.js";',
    files: { "/probe.js": { contentType: "text/javascript", body: probeJs } },
    bodyHtml: '<div class="markdown-body" style="width: 700px"></div>',
    titlePrefix: "PROBE_",
  });
  await page.evaluate(
    (code) => (window as never as { mapProbe: MapProbe }).mapProbe.mount(code),
    LINE,
  );
  await page.waitForSelector(".glyph-map-live path", { state: "attached" });
  return { tileRequests, elsewhere };
}

/** Whether the element is laid out, and inside the live map's box. */
const inMap = (page: Page, selector: string) =>
  page.evaluate((target) => {
    const box = document.querySelector(".glyph-map-live")?.getBoundingClientRect();
    const rect = document.querySelector(target)?.getBoundingClientRect();
    if (!box || !rect || rect.width === 0 || rect.height === 0) return false;
    const inside = rect.left >= box.left && rect.right <= box.right;
    return inside && rect.top >= box.top && rect.bottom <= box.bottom;
  }, selector);

test("a map lays out under the shipped CSP and requests nothing with the basemap off", async ({
  page,
}) => {
  const { tileRequests, elsewhere } = await openMap(page, shippedCsp);

  const live = await page.locator(".glyph-map-live").boundingBox();
  expect(live).toMatchObject({ width: 700, height: 400 });
  expect(await inMap(page, ".glyph-map-live path")).toBe(true);
  expect(await inMap(page, ".leaflet-control-zoom-in")).toBe(true);
  await expect(page.locator(".glyph-map-still")).toBeHidden();
  expect(await page.locator(".glyph-map-live img").count()).toBe(0);
  expect(tileRequests).toEqual([]);
  expect(elsewhere).toEqual([]);
});

test("tiles load from the tile host alone once the basemap is on, and none after it is off", async ({
  page,
}) => {
  const { tileRequests, elsewhere } = await openMap(page, shippedCsp);

  await probe(page, (map) => map.setBasemap(true));
  await expect(page.locator("img.leaflet-tile-loaded").first()).toBeAttached();
  expect(tileRequests.length).toBeGreaterThan(0);
  expect(elsewhere).toEqual([]);

  await probe(page, (map) => map.setBasemap(false));
  await expect(page.locator(".glyph-map-live img")).toHaveCount(0);
  const requested = tileRequests.length;
  const before = await page.locator(".glyph-map-live path").getAttribute("d");
  await page.locator(".leaflet-control-zoom-in").click();
  // The zoom took effect, so a tile layer left behind would have asked for more.
  await expect(page.locator(".glyph-map-live path")).not.toHaveAttribute("d", before ?? "");
  expect(tileRequests).toHaveLength(requested);
});

test("print shows the still drawing in place of the live map, tiles and all", async ({ page }) => {
  await openMap(page, shippedCsp);
  await probe(page, (map) => map.setBasemap(true));
  await expect(page.locator("img.leaflet-tile-loaded").first()).toBeAttached();

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".glyph-map-live")).toBeHidden();
  await expect(page.locator(".glyph-map-note")).toBeHidden();
  await expect(page.locator(".glyph-map-still svg path")).toBeVisible();
});

// Calibration: prove this harness enforces img-src on the map's tiles. If this
// stops failing, the tile test above has gone vacuous.
test("the harness catches a CSP whose img-src lacks remote images", async ({ page }) => {
  const remote = " https: http: data: blob:; media-src";
  expect(shippedCsp).toContain(remote);
  const { tileRequests } = await openMap(
    page,
    shippedCsp.replace(remote, " data: blob:; media-src"),
  );

  await probe(page, (map) => map.setBasemap(true));
  await expect(page.locator("img.leaflet-tile").first()).toBeAttached();
  // Long enough for the routed tiles of the test above to have loaded.
  await page.waitForTimeout(1500);
  expect(await page.locator("img.leaflet-tile-loaded").count()).toBe(0);
  expect(tileRequests).toEqual([]);
});
