import { expect, type Page, test } from "@playwright/test";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { markdownSanitizeSchema } from "@/components/markdown/sanitizeSchema";

// A browser exposes a named <img> as a property of `document`, under its id as
// well, where it wins over the built-in property of that name. The DOM Vitest
// runs on does not, so sanitized markup is opened here. The steps are the ones
// `buildProcessor` chains, whose own imports Node cannot load.

async function openSanitized(page: Page, blocks: string[]) {
  const html = await unified()
    .use(remarkParse)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSanitize, markdownSanitizeSchema)
    .use(rehypeStringify)
    .process(blocks.join("\n\n"));
  await page.setContent(`<!doctype html><title>Notes</title><body>${html}</body>`);
}

function pageProperties(page: Page) {
  return page.evaluate(() => ({
    createElement: typeof document.createElement,
    body: document.body.localName,
    head: document.head.localName,
    defaultView: document.defaultView === window,
    documentElement: document.documentElement.localName,
  }));
}

const BUILT_IN = {
  createElement: "function",
  body: "body",
  head: "head",
  defaultView: true,
  documentElement: "html",
};

test("a document's image does not replace a property of its page", async ({ page }) => {
  await openSanitized(page, [
    "# Notes",
    '<img name="createElement" src="one.png" alt="one">',
    '<img id="body" name="other" src="two.png" alt="two">',
    "```js\nconst a = 1;\n```",
  ]);

  expect(await pageProperties(page)).toEqual(BUILT_IN);
  await expect(page.locator("h1")).toHaveText("Notes");
  await expect(page.locator("pre code")).toHaveText("const a = 1;\n");
  await expect(page.locator("img")).toHaveCount(2);
});

test("the names a document keeps replace nothing and still work", async ({ page }) => {
  await openSanitized(page, [
    '<a id="head" name="defaultView"></a>',
    '<details name="documentElement" open><summary>First</summary>one</details>',
    '<details name="documentElement"><summary>Second</summary>two</details>',
    '<a name="section"></a>',
  ]);

  expect(await pageProperties(page)).toEqual(BUILT_IN);
  await expect(page.locator("[name]")).toHaveCount(4);

  // A details group: opening one member closes the other.
  await page.getByText("Second").click();
  await expect(page.locator("details").first()).toHaveJSProperty("open", false);

  // A legacy anchor is where its fragment leads.
  await page.evaluate(() => {
    location.hash = "#section";
  });
  await expect(page.locator(":target")).toHaveAttribute("name", "section");
});
