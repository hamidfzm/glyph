import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Vitest does not process CSS, so the stylesheets are read from disk.
const read = (file: string) =>
  readFileSync(path.join(process.cwd(), "src/styles", file), "utf-8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );

/** The sheets whose motion follows docs/motion.md throughout. */
const SHEETS = [
  "settings.css",
  "command-palette.css",
  "floating.css",
  "focus-mode.css",
  "workspace-search.css",
  "motion.css",
];
const TIMED = /var\(--glyph-(fast|med|slow)\)/;

it("keeps every duration token between 120 and 200 ms", () => {
  const durations = [...read("tokens.css").matchAll(/--glyph-(?:fast|med|slow): (\d+)ms;/g)];
  expect(durations.map(([, ms]) => Number(ms))).toEqual([120, 160, 200]);
});

it.each([".glyph-leave-focus", ".workspace-search-toggle", ".workspace-search-row"])(
  "gives %s its press feedback",
  (selector) => {
    expect(read("motion.css")).toContain(`${selector}:active`);
  },
);

describe.each(SHEETS)("%s", (sheet) => {
  const css = read(sheet);
  const values = (property: string) =>
    [...css.matchAll(new RegExp(`[{;\\s]${property}:([^;]+);`, "g"))]
      .map(([, value]) => value.trim())
      .filter((value) => value !== "none");

  it("moves only transform and opacity, for as long as a token says", () => {
    for (const value of values("transition").flatMap((list) => list.split(/,(?![^(]*\))/))) {
      expect(value.trim()).toMatch(/^(transform|opacity) /);
      expect(value).toMatch(TIMED);
    }
    for (const value of values("animation")) expect(value).toMatch(TIMED);
  });

  it("animates only transform and opacity", () => {
    for (const [, body] of css.matchAll(/@keyframes [\w-]+ \{([\s\S]*?\})\s*\}/g)) {
      const properties = [...body.matchAll(/([\w-]+):/g)].map(([, property]) => property);
      expect(["transform", "opacity"]).toEqual(expect.arrayContaining(properties));
    }
  });
});
