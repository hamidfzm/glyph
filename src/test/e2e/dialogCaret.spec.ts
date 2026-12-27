import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

// WebKit types at the caret, not at the focused element, and a click on a
// button moves neither: a dialog that only took focus let its keys into the
// document behind it. The DOM Vitest runs on types nothing at a caret.

const ENTRY = fileURLToPath(new URL("../../lib/takeFocus.ts", import.meta.url));

async function bundle(): Promise<string> {
  const lib = { entry: ENTRY, formats: ["iife" as const], name: "focus" };
  const result = await build({
    configFile: false,
    logLevel: "error",
    build: { lib, write: false },
  });
  const [{ output }] = result as { output: { code: string }[] }[];
  return output[0].code;
}

for (const opener of ["click", "key"]) {
  test(`a dialog opened by a ${opener} keeps typed text from the editor, and gives the caret back`, async ({
    page,
  }) => {
    await page.setContent(`
      <div id="editor" contenteditable="true"><p>text</p></div>
      <button id="opener">Close tab</button>
      <div id="dialog" role="dialog" aria-modal="true"><button>Save</button></div>`);
    await page.addScriptTag({ content: await bundle() });
    await page.evaluate(() => {
      const { takeFocus } = (window as unknown as { focus: typeof import("@/lib/takeFocus") })
        .focus;
      const open = () => {
        const giveBack = takeFocus(document.querySelector<HTMLElement>("#dialog button"));
        Object.assign(window, { closeDialog: giveBack });
      };
      document.querySelector("#opener")?.addEventListener("click", open);
      document.addEventListener("keydown", (e) => e.key === "F2" && open());
    });
    const editor = page.locator("#editor");
    await editor.click();
    await page.keyboard.press("End");
    if (opener === "click") await page.locator("#opener").click();
    else await page.keyboard.press("F2");
    await expect(page.getByRole("button", { name: "Save" })).toBeFocused();

    await page.keyboard.type("leak");
    await expect(editor).toHaveText("text");
    await page.evaluate(() => (window as unknown as { closeDialog: () => void }).closeDialog());
    await expect(editor).toBeFocused();
  });
}
