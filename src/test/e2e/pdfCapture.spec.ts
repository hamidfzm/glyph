import { expect, type Page, test } from "@playwright/test";
import { buildAppCss, buildProbe } from "./appBundle";
import { runCspProbe, shippedCsp } from "./cspPage";

// The PDF export captures a block whose text needs shaping as an image
// (preparePdfContent.ts). html2canvas reads only rgb and hsl colors and gives
// up on the whole block at any other, which then exports as unshaped text.
// Only an engine computes those colors (a mixed one comes back as
// `color(srgb ...)`), so Vitest cannot see one. Nor can it see where
// html2canvas draws what it does capture: that takes an engine's layout.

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
const isInk = (data, at) => data[at] < 160 && data[at + 1] < 160 && data[at + 2] < 160;
// The columns of a capture that hold text, by how far they are across it.
window.inkAcross = async (selector) => {
  const { data, width, height } = await window.capture(selector);
  const columns = [];
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      if (!isInk(data, (y * width + x) * 4)) continue;
      columns.push(x / width);
      break;
    }
  }
  return columns;
};
// The share of one capture's text that the other draws elsewhere.
window.inkApart = async (one, other) => {
  const [a, b] = [await window.capture(one), await window.capture(other)];
  if (a.width !== b.width || a.height !== b.height) return 1;
  let ink = 0;
  let apart = 0;
  for (let at = 0; at < a.data.length; at += 4) {
    if (isInk(a.data, at)) ink++;
    if (isInk(a.data, at) !== isInk(b.data, at)) apart++;
  }
  return apart / ink;
};
document.title = "PROBE_READY";
`;

type Capture = (selector: string) => Promise<ImageData>;
interface Probe {
  inkAcross: (selector: string) => Promise<number[]>;
  inkApart: (one: string, other: string) => Promise<number>;
}

// As `wikilinkNodes.ts` builds them.
const LINK = '<a class="wikilink" href="#" data-wikilink="Plugin API">Plugin API</a>';
const BROKEN =
  '<a class="wikilink wikilink--broken" href="#" data-wikilink="Missing" data-wikilink-broken="">Missing</a>';
const TEXT = `این متن به ${LINK} و ${BROKEN} پیوند دارد.`;
// Brackets, which a direction mirrors, and words, which it sets a space apart.
const LINE = "یک جمله فارسی (با پرانتز) و [نشانه] در پایان.";
// Eight black pixels square.
const BLACK_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAAAAADhZOFXAAAADElEQVR4nGNgoA4AAABIAAEuuDx+AAAAAElFTkSuQmCC";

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
<style data-plugin-style>.probe-hidden { display: none; }</style>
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
  <ol id="numbered"><li>متن</li></ol>
  <ol id="bare" style="list-style: none"><li>متن</li></ol>
  <ol id="pictured" style="list-style-image: url(${BLACK_PNG})"><li>متن</li></ol>
  <ol id="numbered-ltr" dir="ltr"><li>Text</li></ol>
  <ol id="bare-ltr" dir="ltr" style="list-style: none"><li>Text</li></ol>
  <!-- Each pair is one line twice, which a browser draws alike: as a document writes it,
       and with the direction html2canvas reads set on an element of its own. -->
  <div dir="ltr"><p id="by-text">${LINE}</p></div>
  <p id="by-element">${LINE}</p>
  <p id="phrase">این ابزار با React (version 19) ساخته شده است.</p>
  <p id="phrase-marked">این ابزار با <span dir="ltr">React (version 19)</span> ساخته شده است.</p>
  <div dir="ltr"><p id="marks">The بِسْمِ word and a 🇮🇷 flag.</p></div>
  <div dir="ltr"><p id="marks-marked">The <span dir="rtl">بِسْمِ</span> word and a 🇮🇷 flag.</p></div>
  <div dir="ltr"><h2 id="tracked">سرفصل فارسی</h2></div>
  <h2 id="untracked">سرفصل فارسی</h2>
  <!-- As PluginStyles.tsx mounts a plugin's sheet: beside the document, not in the head. -->
  <p id="plugin-styled" dir="ltr">Once<span class="probe-hidden"> and twice</span></p>
  <p id="plugin-plain" dir="ltr">Once</p>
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

// KaTeX's own sheet comes this way: without it a formula is drawn twice.
test("draws a block under the styles a plugin adds", async ({ page }) => {
  await openProbe(page);
  const apart = await page.evaluate(() =>
    (window as never as Probe).inkApart("#plugin-styled", "#plugin-plain"),
  );
  expect(apart).toBe(0);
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

const inkAcross = (page: Page, selector: string) =>
  page.evaluate((asked) => (window as never as Probe).inkAcross(asked), selector);

// html2canvas draws a marker left of its item, whatever the item's direction
// (patches/html2canvas@1.4.1.patch): the number of a right-to-left list was cut
// off at the far edge of the capture, away from its text.
test("draws a list's marker on the side its items start", async ({ page }) => {
  await openProbe(page);
  // Each list beside itself without a number: the same text, at the same place.
  const [rtl, rtlText] = [await inkAcross(page, "#numbered"), await inkAcross(page, "#bare")];
  expect(Math.max(...rtl)).toBeGreaterThan(Math.max(...rtlText));
  expect(Math.min(...rtl)).toBe(Math.min(...rtlText));
  // A marker that is a picture goes through code of its own.
  const pictured = await inkAcross(page, "#pictured");
  expect(Math.max(...pictured)).toBeGreaterThan(Math.max(...rtlText));
  expect(Math.min(...pictured)).toBe(Math.min(...rtlText));
  const [ltr, ltrText] = [
    await inkAcross(page, "#numbered-ltr"),
    await inkAcross(page, "#bare-ltr"),
  ];
  expect(Math.min(...ltr)).toBeLessThan(Math.min(...ltrText));
  expect(Math.max(...ltr)).toBe(Math.max(...ltrText));
});

for (const [name, one, other] of [
  ["a line in the direction its text gives it", "#by-text", "#by-element"],
  ["a phrase of the other direction as the line orders it", "#phrase", "#phrase-marked"],
  // Right before too: a run cut inside either would draw it in pieces.
  ["a letter with its marks, and a flag, whole", "#marks", "#marks-marked"],
  ["a tracked heading in a joined script with its letters joined", "#tracked", "#untracked"],
]) {
  test(`draws ${name}`, async ({ page }) => {
    await openProbe(page);
    // Drawn a space off, or letter by letter, most of the text is elsewhere.
    const apart = await page.evaluate(
      ([a, b]) => (window as never as Probe).inkApart(a, b),
      [one, other],
    );
    expect(apart).toBeLessThan(0.02);
  });
}
