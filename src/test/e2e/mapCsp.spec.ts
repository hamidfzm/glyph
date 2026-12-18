import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { ORIGIN, runCspProbe, shippedCsp } from "./cspPage";

// Smoke test for the map engine under the CSP read from tauri.conf.json.
// Leaflet positions everything with inline styles and loads its basemap as
// plain images from another host, so a tighter style-src or img-src would
// leave a map blank in the app while every unit test, which has neither a CSP
// nor a layout, still passed. Tile requests are answered here, never sent.

const read = (file: string) =>
  readFileSync(new URL(`../../../node_modules/leaflet/dist/${file}`, import.meta.url), "utf-8");

const FILES = {
  "/leaflet.js": { contentType: "text/javascript", body: read("leaflet-src.esm.js") },
  "/leaflet.css": { contentType: "text/css", body: read("leaflet.css") },
};
const BODY = `<link rel="stylesheet" href="/leaflet.css">
<div id="map" style="width: 600px; height: 400px"></div>`;
const TILE_HOST = "https://tile.openstreetmap.org";
// A 1x1 transparent PNG.
const TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const runJs = (basemap: boolean) => `
import * as L from "/leaflet.js";
try {
  const el = document.getElementById("map");
  const map = L.map(el, { attributionControl: false }).setView([46.4, 6.5], 9);
  L.polyline([[46.2, 6.14], [46.51, 6.63]]).addTo(map);
  const tiles = { loaded: 0, failed: 0 };
  if (${basemap}) {
    const layer = L.tileLayer("${TILE_HOST}/{z}/{x}/{y}.png");
    layer.on("tileload", () => tiles.loaded++);
    layer.on("tileerror", () => tiles.failed++);
    const settled = new Promise((resolve) => layer.once("load", resolve));
    layer.addTo(map);
    await Promise.race([settled, new Promise((resolve) => setTimeout(resolve, 5000))]);
  }
  const box = el.getBoundingClientRect();
  const line = el.querySelector("path").getBoundingClientRect();
  const zoomIn = el.querySelector(".leaflet-control-zoom-in").getBoundingClientRect();
  const inside = (r) => r.width > 0 && r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom;
  document.title = "MAP_" + JSON.stringify({ ...tiles, lineInView: inside(line), controlsInView: inside(zoomIn) });
} catch (err) {
  document.title = "MAP_FAIL: " + (err instanceof Error ? err.message : String(err));
}
`;

interface Drawn {
  loaded: number;
  failed: number;
  lineInView: boolean;
  controlsInView: boolean;
}

async function drawUnderCsp(page: Page, csp: string, basemap: boolean) {
  const tileRequests: string[] = [];
  const elsewhere: string[] = [];
  await page.route(`${TILE_HOST}/**`, (route) => {
    tileRequests.push(route.request().url());
    return route.fulfill({ contentType: "image/png", body: TILE });
  });
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith(ORIGIN) && !url.startsWith(TILE_HOST) && !url.startsWith("data:")) {
      elsewhere.push(url);
    }
  });
  const title = await runCspProbe(page, {
    csp,
    runJs: runJs(basemap),
    files: FILES,
    bodyHtml: BODY,
    titlePrefix: "MAP_",
  });
  expect(title).not.toMatch(/^MAP_FAIL/);
  return { drawn: JSON.parse(title.slice("MAP_".length)) as Drawn, tileRequests, elsewhere };
}

test("a map without a basemap lays out under the shipped CSP and requests nothing", async ({
  page,
}) => {
  const { drawn, tileRequests, elsewhere } = await drawUnderCsp(page, shippedCsp, false);
  expect(drawn).toMatchObject({ lineInView: true, controlsInView: true });
  expect(tileRequests).toEqual([]);
  expect(elsewhere).toEqual([]);
});

test("a basemap's tiles load under the shipped CSP, from the tile host alone", async ({ page }) => {
  const { drawn, tileRequests, elsewhere } = await drawUnderCsp(page, shippedCsp, true);
  expect(drawn.loaded).toBeGreaterThan(0);
  expect(drawn.failed).toBe(0);
  expect(tileRequests.length).toBe(drawn.loaded);
  expect(elsewhere).toEqual([]);
});

// Calibration: prove this harness enforces img-src on Leaflet's tiles. If this
// stops failing, the test above has gone vacuous.
test("the harness catches a CSP whose img-src lacks remote images", async ({ page }) => {
  expect(shippedCsp).toContain(" https: http: data: blob:; media-src");
  const withoutRemote = shippedCsp.replace(
    " https: http: data: blob:; media-src",
    " data: blob:; media-src",
  );
  const { drawn, tileRequests } = await drawUnderCsp(page, withoutRemote, true);
  expect(drawn.loaded).toBe(0);
  expect(drawn.failed).toBeGreaterThan(0);
  expect(tileRequests).toEqual([]);
});
