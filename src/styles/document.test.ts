import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Vitest does not process CSS, so the stylesheets are read from disk.
const read = (file: string) =>
  readFileSync(path.join(process.cwd(), "src", file), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of every rule one of whose selectors satisfies `matches`. */
function declarationsFor(css: string, matches: (selector: string) => boolean): string {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors.split(",").some((s) => matches(s.trim())))
    .map(([, , body]) => body)
    .join("\n");
}

const markdown = read("styles/markdown.css");
// Plugins, the OS preview and the web viewer keep their sheets beside their code.
const everySheet = readdirSync(path.join(process.cwd(), "src"), {
  recursive: true,
  encoding: "utf-8",
})
  .filter((file) => file.endsWith(".css"))
  .map(read)
  .join("\n");

/** A rule whose subject is a document heading or a pseudo-element of one. */
const styleHeading = (selector: string) =>
  selector.includes(".markdown-body") && /\bh[1-6]\)?(::?[\w-]+)*$/.test(selector);

describe("document styles", () => {
  it("draws no rule beneath a heading, in any stylesheet", () => {
    const headings = declarationsFor(everySheet, styleHeading);
    expect(headings).toContain("font-weight");
    expect(headings).not.toMatch(/border[\w-]*:\s*(?!none|0\b)/);
    expect(headings).not.toMatch(/box-shadow:\s*(?!none)/);
    expect(headings).not.toMatch(/text-decoration[\w-]*:\s*underline/);
  });

  it("draws a callout as a block, with no bar on its leading edge", () => {
    const callout = declarationsFor(markdown, (s) => s === ".markdown-body .markdown-alert");
    expect(callout).toContain("background");
    expect(callout).not.toMatch(/border-inline-start|border-left/);
  });

  it("draws a table with a line under each row, and no grid or stripes", () => {
    const cells = declarationsFor(markdown, (s) => /^\.markdown-body (th|td)$/.test(s));
    expect(cells).toContain("border-bottom");
    expect(cells).not.toMatch(/border(-(top|left|right|inline[\w-]*))?:/);
    expect(cells).not.toContain("background");
    const rows = declarationsFor(markdown, (s) => /^\.markdown-body (tbody )?tr\b/.test(s));
    expect(rows).not.toContain("background");
  });

  it("draws a quote with a line on its leading edge and no fill, apart from a callout", () => {
    const quote = declarationsFor(markdown, (s) => s === ".markdown-body blockquote");
    expect(quote).toContain("border-inline-start");
    expect(quote).not.toContain("background");
  });

  // Faded, the accent fell under 4.5:1 on the page.
  it("shows a link's address in Edit at the accent's full strength", () => {
    const url = declarationsFor(read("styles/editor.css"), (s) => s === ".cm-url");
    expect(url).toContain("color: var(--color-accent)");
    expect(url).not.toContain("opacity");
  });

  // The type's name is clipped, never removed: a screen reader still needs it.
  it("keeps a callout's type name in the page while hiding it from sight", () => {
    const title = declarationsFor(markdown, (s) => s === ".markdown-body .markdown-alert-title");
    expect(title).toContain("overflow: hidden");
    expect(title).not.toMatch(/display:\s*none|visibility:\s*hidden|font-size:\s*0/);
  });

  // `rehypeLayoutLimit` drops the title's class inside three costly layouts.
  it("colors a callout's icon like the text, with or without the title's class", () => {
    const selector = ".markdown-body .markdown-alert > :first-child > .octicon";
    const icon = declarationsFor(markdown, (s) => s === selector);
    expect(icon).toContain("fill: currentColor");
  });
});

type Rgb = [number, number, number];
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("default code theme", () => {
  const theme = read("styles/highlight.css");
  const grounds = [...theme.matchAll(/--glyph-code-bg:\s*(#[\da-f]{6})/gi)].map(([, hex]) => hex);
  const inks = [...new Set([...theme.matchAll(/color:\s*(#[\da-f]{6})/gi)].map(([, hex]) => hex))];
  const named = [...theme.matchAll(/--glyph-code-(?:fg|muted|ok):\s*(#[\da-f]{6})/gi)].map(
    ([, hex]) => hex,
  );

  it("sets its own ground for the light and the dark theme", () => {
    expect(grounds).toHaveLength(2);
    expect(inks.length).toBeGreaterThan(4);
    expect(named).toHaveLength(3);
  });

  it.each(grounds.flatMap((ground) => [...inks, ...named].map((ink) => [ink, ground] as const)))(
    "%s reads on the code block's %s",
    (ink, ground) => {
      expect(contrast(rgb(ink), rgb(ground))).toBeGreaterThanOrEqual(4.5);
    },
  );
});
