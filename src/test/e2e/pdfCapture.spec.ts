import { expect, type Page, test } from "@playwright/test";
import { buildAppCss, buildProbe } from "./appBundle";
import { runCspProbe, shippedCsp } from "./cspPage";

// The PDF export captures a block whose text needs shaping as an image
// (preparePdfContent.ts). html2canvas reads only rgb and hsl colors and gives
// up on the whole block at any other, which then exports as unshaped text.
// Only an engine computes those colors (a mixed one comes back as
// `color(srgb ...)`), so Vitest cannot see one.

const PROBE = `
import { PAGE_MEASURE, rasterizeElement } from "@/lib/export/rasterize";

window.capture = async (selector) => {
  const image = new Image();
  image.src = (await rasterizeElement(document.querySelector(selector), PAGE_MEASURE)).src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
};
document.title = "PROBE_READY";
`;

type Capture = (selector: string) => Promise<ImageData>;

// As `wikilinkNodes.ts` builds them.
const LINK = '<a class="wikilink" href="#" data-wikilink="Plugin API">Plugin API</a>';
const BROKEN =
  '<a class="wikilink wikilink--broken" href="#" data-wikilink="Missing" data-wikilink-broken="">Missing</a>';
const TEXT = `این متن به ${LINK} و ${BROKEN} پیوند دارد.`;

// Every color html2canvas reads but a list marker's, in forms a stylesheet or a
// document's own style attribute can give it.
const MIXED = "color-mix(in srgb, rgb(255 0 0) 50%, rgb(0 0 255))";
const CLEAR_GIF = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const OWN_STYLE = [
  "padding: 24px",
  `background-color: ${MIXED}`,
  // A gradient beside an image, whose address is not to be rewritten.
  `background-image: url(${CLEAR_GIF}), linear-gradient(transparent, oklch(0.6 0.2 250 / 0))`,
  "color: oklch(0.3 0.1 250)",
  `border: 2px solid color-mix(in oklab, red, blue)`,
  `box-shadow: 0 0 2px ${MIXED}`,
  "text-shadow: 0 0 1px lab(50% 40 20)",
  "text-decoration: underline color(display-p3 1 0 0)",
  "-webkit-text-stroke: 0.2px lch(50% 40 20)",
].join("; ");

const BODY = `
<div class="markdown-body" dir="rtl">
  <p id="paragraph">${TEXT}</p>
  <ul id="list"><li>${TEXT}</li></ul>
  <blockquote id="quote"><p>${TEXT}</p></blockquote>
  <p id="own" style="${OWN_STYLE}">متن</p>
  <ul id="marker" style="list-style-image: linear-gradient(oklch(0.6 0.2 30), oklch(0.6 0.2 30))">
    <li>متن</li>
  </ul>
  <blockquote id="lines" style="border-inline-start-color: ${MIXED}">
    <table><tbody><tr><td style="border-bottom: 1px solid ${MIXED}">متن</td></tr></tbody></table>
  </blockquote>
  <p id="lined" dir="ltr" style="font-size: 40px; line-height: normal; color: rgb(0 0 0);
    padding-bottom: 4px; border-bottom: 2px solid rgb(255 0 0)">Hxpg</p>
</div>`;

let probeJs: string;
let appCss: string;

test.beforeAll(async () => {
  probeJs = await buildProbe(PROBE);
  appCss = await buildAppCss();
});

async function openProbe(page: Page, pageStyle = "") {
  await runCspProbe(page, {
    csp: shippedCsp,
    runJs: 'import "/probe.js";',
    files: {
      "/probe.js": { contentType: "text/javascript", body: probeJs },
      "/app.css": { contentType: "text/css", body: appCss },
    },
    // In the head: a capture clones the head and the block's own line only.
    headHtml: `<link rel="stylesheet" href="/app.css"><style>${pageStyle}</style>`,
    bodyHtml: BODY,
    titlePrefix: "PROBE_",
  });
}

const captureWidth = (page: Page, selector: string) =>
  page.evaluate(
    async (asked) => (await (window as never as { capture: Capture }).capture(asked)).width,
    selector,
  );

for (const [block, selector] of [
  ["paragraph that holds wikilinks", "#paragraph"],
  ["list that holds wikilinks", "#list"],
  ["quote that holds wikilinks", "#quote"],
  ["list whose marker is a gradient", "#marker"],
  ["quote and table whose lines are mixed colors", "#lines"],
]) {
  test(`captures a right-to-left ${block}`, async ({ page }) => {
    await openProbe(page);
    expect(await captureWidth(page, selector)).toBeGreaterThan(0);
  });
}

// html2canvas reads the page's own background with every block.
test("captures a block on a page whose own background it cannot parse", async ({ page }) => {
  await openProbe(
    page,
    `html { background: oklch(0.95 0.02 250); } body { background: ${MIXED}; }`,
  );
  // Plain itself, so only the page's colors are in the way.
  expect(await captureWidth(page, "#lined")).toBeGreaterThan(0);
});

test("captures the colors of a document's own style as the page paints them", async ({ page }) => {
  await openProbe(page);
  const pixel = await page.evaluate(async () => {
    const { data, width } = await (window as never as { capture: Capture }).capture("#own");
    // Inside the padding, at the capture's 2x: past its 8px margin and the border.
    const at = (40 * width + 40) * 4;
    return Array.from(data.slice(at, at + 4));
  });
  const purple = [128, 0, 128, 255];
  pixel.forEach((channel, i) => {
    expect(Math.abs(channel - purple[i])).toBeLessThanOrEqual(2);
  });
});

// html2canvas measures a font's baseline in the page, under the app's own
// styles: measured wrong, a wikilink's line runs through its text.
test("draws a line of text above the border under it", async ({ page }) => {
  await openProbe(page);
  const rows = await page.evaluate(async () => {
    const { data, width, height } = await (window as never as { capture: Capture }).capture(
      "#lined",
    );
    const holds = (y: number, isIt: (r: number, g: number, b: number) => boolean) => {
      for (let i = y * width * 4; i < (y + 1) * width * 4; i += 4) {
        if (isIt(data[i], data[i + 1], data[i + 2])) return true;
      }
      return false;
    };
    const all = Array.from({ length: height }, (_, y) => y);
    return {
      text: all.filter((y) => holds(y, (r, g, b) => r < 80 && g < 80 && b < 80)),
      border: all.filter((y) => holds(y, (r, g, b) => r > 200 && g < 60 && b < 60)),
    };
  });
  expect(rows.text.length).toBeGreaterThan(20);
  expect(rows.border.length).toBeGreaterThan(0);
  // The descenders of "pg" too. Measured wrong, they are drawn 17px lower.
  expect(Math.max(...rows.text)).toBeLessThan(Math.min(...rows.border));
});
