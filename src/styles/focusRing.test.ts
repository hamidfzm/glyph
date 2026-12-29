import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Vitest does not process CSS, so the stylesheets are read from disk.
const DIR = path.join(process.cwd(), "src/styles");
const files = readdirSync(DIR).filter((file) => file.endsWith(".css"));

interface Rule {
  selectors: string[];
  body: string;
}

function rulesOf(css: string): Rule[] {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selectors: selector.split(",").map((part) => part.trim()),
    body,
  }));
}

/** Surfaces that hold focus without being a control, or show it as a text caret in a framed box. */
const NOT_A_CONTROL = [
  ".prompt-overlay",
  ".lightbox-overlay",
  ".glyph-canvas-node-editor",
  ".glyph-canvas-edge-label-editor",
  // Its box draws the ring: see the composer case below.
  ".ai-composer-input",
];

const withoutFocus = (selector: string) => selector.replace(/:focus(-visible)?/g, "");

/** Whether a rule draws something in the ring's place when the control is focused. */
function marksFocus(rule: Rule, control: string): boolean {
  const onFocus = rule.selectors.some(
    (selector) => selector.includes(":focus") && withoutFocus(selector).includes(control),
  );
  return onFocus && /box-shadow:|border-color:|border-bottom-color:|outline: \d/.test(rule.body);
}

describe("keyboard focus", () => {
  it("has a default ring", () => {
    const ring = rulesOf(readFileSync(path.join(DIR, "app.css"), "utf-8")).find((rule) =>
      rule.selectors[0].startsWith(":where(:focus-visible"),
    );
    expect(ring?.body).toContain("outline: 2px solid var(--color-accent)");
  });

  it("draws none around the window for the viewer, which only holds the focus", () => {
    const css = readFileSync(path.join(DIR, "lightbox.css"), "utf-8");
    const overlay = rulesOf(css).find((rule) => rule.selectors.includes(".lightbox-overlay"));
    expect(overlay?.body).toContain("outline: none");
  });

  // The input sits in a box with the send button, and the box shows the focus.
  it("rings the chat composer's box while the input inside it has focus", () => {
    const box = rulesOf(readFileSync(path.join(DIR, "ai-chat.css"), "utf-8")).find((rule) =>
      rule.selectors.includes(".ai-composer:focus-within"),
    );
    expect(box?.body).toMatch(/outline: \d/);
  });

  it.each(files)("%s never removes the ring without drawing something in its place", (file) => {
    const rules = rulesOf(readFileSync(path.join(DIR, file), "utf-8"));
    const bare = rules
      .filter((rule) => /outline: *(none|0)\b/.test(rule.body))
      .flatMap((rule) => rule.selectors.map(withoutFocus))
      .filter((control) => !NOT_A_CONTROL.includes(control))
      .filter((control) => !rules.some((rule) => marksFocus(rule, control)));
    expect(bare).toEqual([]);
  });
});
