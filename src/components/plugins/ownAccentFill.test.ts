import { describe, expect, it } from "vitest";
import { setsAccent } from "./ownAccentFill";

describe("setsAccent", () => {
  it.each([
    ".dark { --color-accent: #e5a00d }",
    ":root{--color-accent:#e5a00d}",
    ":root, .other { --color-accent : red; }",
    "@media (min-width: 1px) { :root.dark { color: red; --color-accent: red } }",
    ".badge { color: red } html.dark { --color-accent: red }",
    "/* My theme */\n.dark { --color-accent: red }",
    ".a { color: red }\n/* dark */\n:root.dark { --color-accent: red }",
    '@charset "utf-8";\n@import url(x.css);\n.dark { --color-accent: red }',
  ])("is true for a theme-level rule: %s", (css) => {
    expect(setsAccent(css)).toBe(true);
  });

  it.each([
    "",
    ".badge { color: var(--color-accent) }",
    ".my-panel { --color-accent: red }",
    ".dark .my-panel { --color-accent: red }",
    ":root:not(.dark) { --color-accent: red }",
    ":root { --color-accent-hover: red }",
    "{ --color-accent: red }",
    "html { --color-accent: red }",
    ":root { /* --color-accent: red */ }",
    "/* .dark { --color-accent: red }",
  ])("is false for a sheet that reads the accent or sets it for its own widget: %s", (css) => {
    expect(setsAccent(css)).toBe(false);
  });
});
