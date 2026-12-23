import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import tailwindcss from "@tailwindcss/vite";
import { build } from "vite";
import { MAX_DEPTH } from "@/lib/markdown/rehypeDepthLimit";
import { APP_CLASS, costOf } from "@/lib/markdown/rehypeLayoutLimit";
import { runCspProbe, shippedCsp } from "./cspPage";

// A document nested up to the limit must not end the page. The engine's layout
// recurses over what is mounted and takes the whole process down when it runs
// out of stack, which no error boundary sees and the unit tests, with no
// layout, would pass. In Chromium as well (WebView2, the Android WebView):
// it gives up at a fraction of the depth WebKit takes.

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

// The app's stylesheet, the plugins' own, and those of the libraries they load.
const STYLES = [
  "src/styles/app.css",
  "src/preview/preview.css",
  "src/web/web.css",
  ...readdirSync(path.join(ROOT, "src/plugins/core"), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".css"))
    .map((file) => `src/plugins/core/${file}`),
  "katex/dist/katex.min.css",
  "leaflet/dist/leaflet.css",
];

const PROBE_ID = "virtual:nesting-probe";
const PROBE = `
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { MarkdownContent } from "@/components/markdown/MarkdownContent";
import { renderPageHtml } from "@/lib/export/site/renderPage";

const root = createRoot(document.querySelector(".markdown-body"));
window.show = (content) => root.render(createElement(MarkdownContent, { content }));
window.showExported = async (content) => {
  const page = document.body.appendChild(document.createElement("main"));
  page.className = "markdown-body";
  page.innerHTML = await renderPageHtml({ content, resolutions: new Map() });
};
document.title = "PROBE_READY";
`;

let probeJs: string;
let appCss: string;

test.beforeAll(async () => {
  const built = await build({
    configFile: false,
    logLevel: "silent",
    root: ROOT,
    resolve: { alias: { "@": path.join(ROOT, "src") } },
    plugins: [
      {
        name: "nesting-probe",
        resolveId: (id) => (id === PROBE_ID ? `\0${PROBE_ID}` : null),
        load: (id) => (id === `\0${PROBE_ID}` ? PROBE : null),
      },
    ],
    build: {
      write: false,
      rollupOptions: {
        input: PROBE_ID,
        output: { format: "es", inlineDynamicImports: true },
      },
    },
  });
  const outputs = Array.isArray(built) ? built : [built];
  const chunks = outputs.flatMap((result) => ("output" in result ? result.output : []));
  const entry = chunks.find((chunk) => chunk.type === "chunk");
  if (entry?.type !== "chunk") throw new Error("the nesting probe did not build");
  probeJs = entry.code;

  const styles = await build({
    configFile: false,
    logLevel: "silent",
    root: ROOT,
    plugins: [tailwindcss()],
    build: { write: false, rollupOptions: { input: STYLES } },
  });
  appCss = (Array.isArray(styles) ? styles : [styles])
    .flatMap((result) => ("output" in result ? result.output : []))
    .map((file) => (file.fileName.endsWith(".css") && "source" in file ? String(file.source) : ""))
    .join("");
});

async function openProbe(page: Page, css = "") {
  await runCspProbe(page, {
    csp: shippedCsp,
    runJs: 'import "/probe.js";',
    files: {
      "/probe.js": { contentType: "text/javascript", body: probeJs },
      "/app.css": { contentType: "text/css", body: css },
    },
    bodyHtml: '<link rel="stylesheet" href="/app.css"><div class="markdown-body"></div>',
    titlePrefix: "PROBE_",
  });
}

const show = (page: Page, content: string) =>
  page.evaluate((text) => (window as never as { show(content: string): void }).show(text), content);

/** Lay out and paint what is shown: reading its text does not, and those are what can crash or hang. */
async function layOut(page: Page) {
  const ms = await page.evaluate(async () => {
    const { body } = document;
    // It may have been laid out for a frame already.
    body.style.display = "none";
    void body.offsetHeight;
    const start = performance.now();
    body.style.display = "";
    void body.offsetHeight;
    // The second frame starts once the first is painted.
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    return performance.now() - start;
  });
  // Milliseconds in practice. A hang ends the test at its timeout instead.
  expect(ms).toBeLessThan(3_000);
}

/** A class in a selector, still escaped. */
const CLASS = /\.((?:\\.|[\w-])+)/g;

// Each with the levels it is charged. The styles that ended Chromium's page
// process at a higher limit, columns and inline tables, are not mounted this deep
// any more (`rehypeLayoutLimit`), so these are the elements in what still is.
for (const [name, tag, levels] of [
  ["plain elements", "<div>", 1],
  ["inline blocks", '<span style="display:inline-block">', 1],
  ["flex boxes", '<div style="display:flex;overflow:auto">', 1],
  ["code blocks", '<pre style="display:inline-block">', 2],
  ["tables", '<table style="float:left"><caption>', 3],
  ["details", '<details open style="display:inline-block">', 3],
] as const) {
  test(`the page outlives ${name} nested up to the limit`, async ({ page }) => {
    await openProbe(page);
    // In a block, or Markdown wraps an inline tag in a paragraph. The block and
    // the text are a level each.
    const nested = (count: number) => `<div>${tag.repeat(count)}deepest`;
    const deepest = Math.floor((MAX_DEPTH - 2) / levels);

    await show(page, nested(deepest));
    await expect(page.locator(".markdown-body")).toContainText("deepest");
    await layOut(page);
    await show(page, "# After");
    await expect(page.locator("h1")).toHaveText("After");

    await show(page, nested(deepest + 1));
    await expect(page.locator("[data-render-error]")).toBeVisible();
  });
}

// Far below the depth limit, an engine lays the content of some elements out
// again at every level around them. Nothing interrupts a layout, so without
// `rehypeLayoutLimit` each of these hangs at least one of the two engines.
for (const [name, tag, around = ""] of [
  ["columns", '<div style="columns:2">'],
  [
    "flex boxes in columns",
    '<blockquote style="display:flex;max-height:100px">',
    '<div style="columns:2">',
  ],
  [
    "flex boxes in columns with a split name",
    '<blockquote style="display:flex;max-height:100px">',
    '<div style="col/**/umns:2">',
  ],
  [
    "flex boxes in pages, which WebKit makes of columns",
    '<blockquote style="display:flex;max-height:100px">',
    '<div style="overflow:-webkit-paged-x">',
  ],
  ["columns after half a comment", '<div style="/*;color:*/columns:2">'],
  ["ruby text", '<ruby>a<rt><kbd style="display:inline-block;width:90%">a b '],
  [
    "floats on a line grid",
    '<div style="float:left"><p>',
    '<div style="-webkit-line-grid:x;-webkit-line-align:edges">',
  ],
  [
    "flex boxes with a padding a variable makes a percentage",
    '<div class="p-4" style="display:flex">',
    '<div style="--spacing:1%">',
  ],
  ["grid tracks", '<div style="display:grid;grid-template-columns:1fr 1fr">'],
  ["grids with a percentage padding", '<div style="display:grid;padding:1%">'],
  ["percentage paddings", '<div style="padding:1%">'],
  ["sticky boxes", '<div style="position:sticky">'],
  // Classes of the app's own, which a document can name.
  ["flex columns as high as their parent", '<div class="flex flex-col h-full">'],
  ["grids half as wide as their parent", '<div class="grid max-w-[50%]">'],
  ["grids by class with a width by style", '<div class="grid" style="width:50%">'],
] as const) {
  test(`the page lays out nested ${name}`, async ({ page }) => {
    test.setTimeout(30_000);
    await openProbe(page, appCss);
    await show(page, `${around}${tag.repeat(45)}deepest`);
    await expect(page.locator(".markdown-body")).toContainText("deepest");
    await layOut(page);
  });
}

// An exported page keeps a style as it is written, which the browser then reads,
// and its tables have no wrapper that keeps their layout apart.
for (const [name, content] of [
  [
    "flex boxes in columns with an escaped name",
    `<div style="\\63olumns:2">${'<blockquote style="display:flex;max-height:100px">'.repeat(45)}`,
  ],
  ["tables as high as their parent", '<table height="100%"><tr><td>'.repeat(30)],
  [
    "boxes that columns cannot break",
    '<div style="columns:2"><dl style="display:flex"><dd><span><table style="float:left"><tr><td>' +
      `<blockquote style="overflow:scroll">${"a<img width=9> ".repeat(700)}`,
  ],
  [
    "backgrounds clipped to the text of floated rows",
    '<table><tr style="float:right"><th style="background-clip:text">'.repeat(10),
  ],
  [
    "floats in balanced lines",
    `<div style="text-wrap:balance">${'<div style="float:left"><q><dl>'.repeat(6)}`,
  ],
  [
    "tables in vertical text",
    `<div style="writing-mode:vertical-rl">${"<table><tr><td>".repeat(30)}`,
  ],
] as const) {
  test(`an exported page lays out nested ${name}`, async ({ page }) => {
    test.setTimeout(30_000);
    await openProbe(page, appCss);
    await page.evaluate(
      (text) =>
        (window as never as { showExported(content: string): Promise<void> }).showExported(text),
      `${content}deepest`,
    );
    await expect(page.locator("main")).toContainText("deepest");
    await layOut(page);
  });
}

// The styles `rehypeLayoutLimit` takes for cheap must be cheap together, and
// between the costly ones it lets through.
test("the page lays out everyday styles nested up to the limit", async ({ page }) => {
  test.setTimeout(30_000);
  await openProbe(page, appCss);
  const box = "margin:1px auto;padding:2px 3px;border:1px solid;line-height:1.5;width:90%;";
  const cheap = [
    `${box}display:flex;flex-wrap:wrap;align-items:center;gap:4px`,
    `${box}display:inline-block;height:300px;vertical-align:middle`,
    `${box}float:left;overflow:auto;max-width:95%`,
    `${box}position:relative;text-align:center;font-size:99%`,
  ].map((style) => `<div style="${style}">`);
  const costly = '<div style="display:grid;grid-template-columns:1fr 1fr;padding:1%">';
  const deep = (cheap.join("").repeat(12) + costly).repeat(3);
  await show(page, `${deep}deepest`);
  await expect(page.locator(".markdown-body")).toContainText("deepest");
  await layOut(page);
});

// A document can name any class of the app's own, together with any other class
// and style. One that lays its element out in a costly way has to count.
test("the layout limit counts every class with a costly layout or paint", async ({ page }) => {
  await openProbe(page, appCss);
  const rules = await page.evaluate(() => {
    const found: [selector: string, declarations: string[]][] = [];
    const walk = (list: CSSRuleList) => {
      for (const rule of list) {
        if (rule instanceof CSSStyleRule) {
          const { style, selectorText } = rule;
          const names = Array.from(style);
          found.push([selectorText, names.map((n) => `${n}:${style.getPropertyValue(n)}`)]);
        }
        if ("cssRules" in rule) walk(rule.cssRules as CSSRuleList);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return found;
  });

  const LAYOUT =
    /^(?:aspect-ratio|border-[a-z-]*radius|(?:-webkit-)?(?:backdrop-)?filter|clip-path|column-(?:count|width)|display|flex|grid|(?:-webkit-)?mask|mix-blend-mode|position|writing-mode|zoom)/;
  const SIZE = /^(?:height|margin|max-|min-|padding|width)[^:]*:.*%/;
  const costly = rules
    .filter(([, declarations]) =>
      declarations.some((one) => (LAYOUT.test(one) || SIZE.test(one)) && costOf(one) !== "none"),
    )
    .flatMap(([selectors]) => selectors.split(/,(?![^([]*[)\]])/))
    .filter((selector) => !selector.includes("::"))
    .flatMap((selector) => [...(selector.split(/[\s>+~]+/).pop() ?? "").matchAll(CLASS)])
    .map(([, name]) => name.replace(/\\(.)/g, "$1"));
  expect(costly).toEqual(
    expect.arrayContaining(["sticky", "h-full", "nb-row", "blur", "vlist-t", "rounded-full"]),
  );
  // Their corners are too small to cost much; the test below nests them.
  const cheap = new Set(["markdown-alert", "markdown-embed"]);
  const missed = costly.filter((name) => !APP_CLASS.test(name) && !cheap.has(name));
  expect([...new Set(missed)]).toEqual([]);
});

// The classes that do not count, all at once and with everyday styles.
test("the page lays out the classes that do not count, nested", async ({ page }) => {
  test.setTimeout(30_000);
  await openProbe(page, appCss);
  const names = [...appCss.matchAll(CLASS)].map(([, name]) => name.replace(/\\(.)/g, "$1"));
  const free = [...new Set(names)].filter((name) => /^[a-z]/i.test(name) && !APP_CLASS.test(name));
  expect(free).toContain("markdown-alert");
  for (let i = 0; i < free.length; i += 5) {
    const attribute = free
      .slice(i, i + 5)
      .join(" ")
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;");
    const tags =
      `<div class="${attribute}" style="width:50%;overflow:hidden;opacity:.9">` +
      `<div class="${attribute}" style="display:flex;align-items:center;justify-content:center">`;
    const around = '<div class="katex leaflet-container">';
    await show(page, `${around}${tags.repeat(23)}${i}</div>`);
    await expect(page.locator(".markdown-body")).toHaveText(String(i));
    await layOut(page);
  }
});
