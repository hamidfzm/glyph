import { expect, test } from "@playwright/test";
import { buildAppCss } from "./appBundle";
import { runCspProbe, shippedCsp } from "./cspPage";

// A task's line takes its direction from its text, and its item takes its side
// from the document. Hung in the line by a margin, the checkbox landed on the
// first word wherever the two differ, and in a right-to-left document on its
// own. Only an engine lays a line out, so Vitest cannot see it.

const TASK = (text: string) =>
  `<li class="task-list-item"><input type="checkbox" disabled> ${text}</li>`;
// A document of each direction, with a task of each.
const BODY = ["ltr", "rtl"]
  .map(
    (dir) => `
<div class="markdown-body" dir="${dir}" style="width: 400px">
  <ul class="contains-task-list">${TASK("An English task")}${TASK("یک کار فارسی")}</ul>
</div>`,
  )
  .join("");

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
      const isRtl = getComputedStyle(item).direction === "rtl";
      return {
        // Clear of the text, on the side the item starts.
        isBeside: isRtl ? box.left >= text.right : box.right <= text.left,
        isOnTheLine: box.top >= text.top && box.bottom <= text.bottom,
      };
    }),
  );
  // A left-to-right document's two tasks, then a right-to-left one's.
  expect(tasks).toEqual(Array(4).fill({ isBeside: true, isOnTheLine: true }));
});
