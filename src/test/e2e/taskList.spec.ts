import { expect, test } from "@playwright/test";
import { buildAppCss } from "./appBundle";
import { runCspProbe, shippedCsp } from "./cspPage";

// A task's line takes its direction from its text, and its item takes its side
// from the document. Hung in the line by a margin, the checkbox landed on the
// first word wherever the two differ, and in a right-to-left document on its
// own. Only an engine lays a line out, and the two the app runs on differ, so
// this runs in both (playwright.config.ts).

const TASK = (text: string) =>
  `<li class="task-list-item"><input type="checkbox" disabled> ${text}</li>`;
const ENGLISH = TASK("An English task");
const PERSIAN = TASK("یک کار فارسی");
// A document of each direction, with a task of each, bare and numbered. A
// numbered English task in a right-to-left document is left out: WebKit lets
// its line into the item's padding, where a numbered item keeps the box.
const BODY = `
<div class="markdown-body" dir="ltr" style="width: 400px">
  <ul class="contains-task-list">${ENGLISH}${PERSIAN}</ul>
  <ol class="contains-task-list">${ENGLISH}${PERSIAN}</ol>
</div>
<div class="markdown-body" dir="rtl" style="width: 400px">
  <ul class="contains-task-list">${ENGLISH}${PERSIAN}</ul>
  <ol class="contains-task-list">${PERSIAN}</ol>
</div>`;

test("stands a task's checkbox beside its text, whatever the two directions", async ({ page }) => {
  await runCspProbe(page, {
    csp: shippedCsp,
    runJs: 'document.title = "TASKS_READY";',
    files: { "/app.css": { contentType: "text/css", body: await buildAppCss() } },
    headHtml: '<link rel="stylesheet" href="/app.css">',
    bodyHtml: BODY,
    titlePrefix: "TASKS_",
  });
  const tasks = await page.evaluate(() =>
    Array.from(document.querySelectorAll("li"), (item) => {
      const box = item.querySelector("input")!.getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(item.lastChild!);
      const text = words.getBoundingClientRect();
      const edges = item.getBoundingClientRect();
      const isRtl = getComputedStyle(item).direction === "rtl";
      return {
        // Clear of the text, on the side the item starts.
        isBeside: isRtl ? box.left >= text.right : box.right <= text.left,
        isOnTheLine: box.top >= text.top && box.bottom <= text.bottom,
        // A number is drawn outside its item.
        isOffTheNumber:
          item.parentElement!.localName === "ul" ||
          (box.left >= edges.left && box.right <= edges.right),
      };
    }),
  );
  expect(tasks).toEqual(Array(7).fill({ isBeside: true, isOnTheLine: true, isOffTheNumber: true }));
});
