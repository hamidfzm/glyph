import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import * as styles from "./contextMenuStyles";

const editorCss = readFileSync(path.join(process.cwd(), "src/styles/editor.css"), "utf-8");
const ruleOf = (selector: string) => editorCss.split(`\n${selector} {`)[1].split("}")[0];

it.each(Object.entries(styles))("%s takes every color from a token", (_name, classes) => {
  expect(classes).not.toMatch(/#[\da-f]{3,8}|rgba?\(/i);
});

it.each([
  ["the shared menu", styles.SURFACE_CLASS],
  ["the editor's menu", ruleOf(".cm-editor-menu")],
  ["the spelling menu", ruleOf(".spellcheck-menu")],
])("%s has the floating shadow and the interface's text size", (_name, surface) => {
  expect(surface).toContain("var(--glyph-shadow-pop)");
  expect(surface).toContain("var(--glyph-text-base)");
});

it("shows a destructive row in the error color, whose contrast contrast.test.ts checks", () => {
  expect(styles.DANGER_CLASS).toBe("text-[var(--color-error)]");
});
