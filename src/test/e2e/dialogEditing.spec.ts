import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { build } from "vite";

// What an engine does to an editor behind a dialog, which the DOM Vitest runs on
// does not. WebKit types at the caret, not at the focused element, and a click
// on a button leaves the caret where it was (and, off Linux, focuses nothing).
// Every engine keeps one undo history for the page, so undo in a dialog goes on
// to the last edit of the document.

async function addModule(page: Page, file: string, name: string) {
  const entry = fileURLToPath(new URL(`../../lib/${file}`, import.meta.url));
  const result = await build({
    configFile: false,
    logLevel: "error",
    build: { lib: { entry, formats: ["iife"], name }, write: false },
  });
  const [{ output }] = result as { output: { code: string }[] }[];
  await page.addScriptTag({ content: output[0].code });
}

interface Bundles {
  focus: typeof import("@/lib/takeFocus");
  cover: typeof import("@/lib/appCover");
  closeDialog: () => void;
}

/** An editor with "text" typed in it, and a dialog a click or F2 opens. */
async function openPage(page: Page) {
  await page.setContent(`
    <div id="editor" contenteditable="true"><p><br></p></div>
    <button id="opener">Close tab</button>
    <div role="dialog" aria-modal="true"><button>Save</button><input aria-label="Name" /></div>`);
  await addModule(page, "takeFocus.ts", "focus");
  await addModule(page, "appCover.ts", "cover");
  await page.evaluate(() => {
    const app = window as unknown as Bundles;
    const open = () => {
      const focused = document.activeElement;
      const home = focused === document.body ? document.querySelector("#editor") : focused;
      home?.setAttribute("data-home", "");
      const uncover = app.cover.coverApp("above");
      const giveBack = app.focus.takeFocus(document.querySelector<HTMLElement>("[role] button"));
      app.closeDialog = () => {
        uncover();
        giveBack();
      };
    };
    document.querySelector("#opener")?.addEventListener("click", open);
    document.addEventListener("keydown", (e) => e.key === "F2" && open());
  });
  await page.locator("#editor").click();
  await page.keyboard.type("text");
  return page.locator("#editor");
}

const closeDialog = (page: Page) =>
  page.evaluate(() => (window as unknown as Bundles).closeDialog());

for (const opener of ["click", "key"]) {
  test(`a dialog opened by a ${opener} keeps typed text from the editor`, async ({ page }) => {
    const editor = await openPage(page);
    if (opener === "click") await page.locator("#opener").click();
    else await page.keyboard.press("F2");
    await expect(page.getByRole("button", { name: "Save" })).toBeFocused();

    await page.keyboard.type("leak");
    await expect(editor).toHaveText("text");
    await closeDialog(page);
    // Back to what had it: the clicked button, or the editor when the engine
    // (WebKit on macOS and Windows) gives a clicked button no focus.
    await expect(page.locator("[data-home]")).toBeFocused();
    if (opener === "key") await expect(editor).toBeFocused();
  });
}

test("undo in a dialog stops at the dialog's own fields", async ({ page }) => {
  const editor = await openPage(page);
  await page.keyboard.press("F2");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor).toHaveText("text");

  const field = page.getByLabel("Name");
  await field.click();
  await page.keyboard.type("a");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(field).toHaveValue("");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor).toHaveText("text");
});
