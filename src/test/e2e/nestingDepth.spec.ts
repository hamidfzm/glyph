import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";
import { MAX_DEPTH } from "@/lib/markdown/rehypeDepthLimit";
import { runCspProbe, shippedCsp } from "./cspPage";

// A document nested up to the limit must not end the page. The engine's layout
// recurses over what is mounted and takes the whole process down when it runs
// out of stack, which no error boundary sees and the unit tests, with no
// layout, would pass. In Chromium as well (WebView2, the Android WebView):
// it gives up at a fraction of the depth WebKit takes.

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

const PROBE_ID = "virtual:nesting-probe";
const PROBE = `
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { MarkdownContent } from "@/components/markdown/MarkdownContent";

const root = createRoot(document.querySelector(".markdown-body"));
window.show = (content) => root.render(createElement(MarkdownContent, { content }));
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
});

const INLINE = "display:inline-block;columns:1";

// Each with the levels it is charged. The ones that ended Chromium's page
// process at a higher limit, and a plain one.
for (const [name, tag, levels] of [
  ["plain elements", "<div>", 1],
  ["inline blocks with columns", `<span style="${INLINE}">`, 1],
  ["inline tables", '<span style="display:inline-table">', 1],
  ["code blocks", `<pre style="${INLINE}">`, 2],
  ["tables", '<table style="display:inline-table"><caption>', 3],
  ["details", '<details open style="display:inline-table">', 3],
] as const) {
  test(`the page outlives ${name} nested up to the limit`, async ({ page }) => {
    await runCspProbe(page, {
      csp: shippedCsp,
      runJs: 'import "/probe.js";',
      files: { "/probe.js": { contentType: "text/javascript", body: probeJs } },
      bodyHtml: '<div class="markdown-body"></div>',
      titlePrefix: "PROBE_",
    });
    const show = (content: string) =>
      page.evaluate(
        (text) => (window as never as { show(content: string): void }).show(text),
        content,
      );
    // In a block, or Markdown wraps an inline tag in a paragraph. The block and
    // the text are a level each.
    const nested = (count: number) => `<div>${tag.repeat(count)}deepest`;
    const deepest = Math.floor((MAX_DEPTH - 2) / levels);

    await show(nested(deepest));
    await expect(page.locator(".markdown-body")).toContainText("deepest");
    // Reading the text lays nothing out, and the layout is what can crash.
    await page.evaluate(() => document.body.offsetHeight);
    await show("# After");
    await expect(page.locator("h1")).toHaveText("After");

    await show(nested(deepest + 1));
    await expect(page.locator("[data-render-error]")).toBeVisible();
  });
}
