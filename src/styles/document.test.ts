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

describe("selection styles", () => {
  // WebKit filled selected lines across the whole pane, not just the text column.
  it.each([".markdown-body", ".notebook-body"])("keeps the highlight inside %s", (column) => {
    expect(declarationsFor(everySheet, (s) => s === column)).toContain("position: relative");
  });
});

describe("editor styles", () => {
  // Faded, the accent fell under 4.5:1 on the page.
  it("shows a link's address in Edit at the accent's full strength", () => {
    const url = declarationsFor(everySheet, (s) => s.endsWith(".cm-url"));
    expect(url).toContain("color: var(--color-accent)");
    expect(url).not.toContain("opacity");
  });
});

describe("focus mode styles", () => {
  // An open chat panel's own display once outranked this and stayed on screen.
  it("hides the chrome over any display its own styles set", () => {
    const hidden = declarationsFor(read("styles/focus-mode.css"), (s) =>
      s.startsWith("[data-focus-mode] .ai-chat-panel"),
    );
    expect(hidden).toContain("display: none !important");
  });

  // A document's own HTML can use the same class names.
  it("hides nothing inside the document", () => {
    const [selectors] = read("styles/focus-mode.css").split("{");
    for (const selector of selectors.split(",")) {
      expect(selector).toContain(":not([data-document-pane] *)");
    }
  });

  it("leaves the title bar its window buttons, and hides the rest in its place", () => {
    expect(read("styles/focus-mode.css")).toMatch(
      /\.window-bar > :not\(\.window-controls, \.glyph-window-edge\) \{\s*visibility: hidden/,
    );
  });
});

describe("title bar styles", () => {
  // On Windows they are characters, and a copy of the page pasted them as boxes.
  it("keeps the window's icons out of a selection", () => {
    const css = read("styles/title-bar.css");
    expect(declarationsFor(css, (s) => s === ".window-button")).toContain("user-select: none");
  });

  it("keeps Settings below the window's buttons, also where it fills the window", () => {
    const [large, small] = read("styles/settings.css").split("(max-height: 480px)");
    expect(declarationsFor(large, (s) => s === ".settings-dialog")).toMatch(
      /height: min\(.*100vh - 2 \* var\(--glyph-title-row,/,
    );
    expect(declarationsFor(small, (s) => s === ".settings-dialog")).toMatch(
      /padding: var\(--glyph-title-row,/,
    );
  });

  it("keeps a tab wide enough to read, and room beside the tabs to drag the window by", () => {
    const tab = declarationsFor(read("styles/tabs.css"), (s) => s === ".tab-item");
    expect(tab).toContain("min-width: 120px");
    // Dragging one would select its name.
    expect(tab).toContain("user-select: none");
    const plus = declarationsFor(
      read("styles/title-bar.css"),
      (s) => s === ".window-bar > .mode-toggle-btn",
    );
    expect(plus).toContain("margin-inline-end: 48px");
  });

  it("keeps a tab's width and its icon's gap the same in every engine and direction", () => {
    const css = read("styles/tabs.css");
    // Chromium leaves a flex-basis out of the tab's width, so tabs would move.
    const room = declarationsFor(css, (s) => s === ".tab-activate::after");
    expect(room).toContain("width: 19px");
    // The name's own direction would put a gap of its own on the far side.
    expect(declarationsFor(css, (s) => s.endsWith(".tab-label"))).not.toContain("margin");
    const icon = declarationsFor(css, (s) => s === ".tab-activate > :not(.tab-label)");
    expect(icon).toContain("margin-inline-end");
  });

  // Without a workspace the menu's button is the last one there, and stays put.
  it("pushes no button but the sidebar's to the sidebar's edge", () => {
    const pushed = declarationsFor(
      read("styles/title-bar.css"),
      (s) => s.startsWith(".window-bar-lead ") && !s.includes('"toggle-files-sidebar"'),
    );
    expect(pushed).not.toContain("margin-inline-start: auto");
    const sidebar = declarationsFor(read("styles/title-bar.css"), (s) =>
      s.endsWith('[data-tip-command="toggle-files-sidebar"]'),
    );
    expect(sidebar).toContain("margin-inline-start: auto");
  });

  it("keeps the window's buttons in the window however wide the sidebars are", () => {
    const css = read("styles/title-bar.css");
    const lead = declarationsFor(css, (s) => s === ".window-bar-lead");
    expect(lead).not.toContain("flex-shrink: 0");
    // The tabs give way first, down to one of them.
    expect(declarationsFor(css, (s) => s === ".window-bar .tab-bar-scroll")).toContain(
      "flex: 0 9999 auto",
    );
    const some = ".window-bar .tab-bar-scroll:not(:empty)";
    expect(declarationsFor(css, (s) => s === some)).toContain("min-width: 120px");
  });

  it("draws the window's edge on Linux alone", () => {
    const css = read("styles/title-bar.css");
    expect(declarationsFor(css, (s) => s === ".glyph-window-edge")).toContain("display: none");
    const linux = '[data-platform="linux"] .glyph-window-edge';
    expect(declarationsFor(css, (s) => s === linux)).toContain("display: block");
  });

  it("narrows the chat panel before its own buttons leave the window", () => {
    const css = read("styles/ai-chat.css");
    expect(declarationsFor(css, (s) => s === ".ai-chat-panel")).toContain("flex-shrink: 1");
  });

  it.each(["[data-scroll-container]", ".markdown-host"])(
    "keeps what %s shows from covering the window's buttons, except in print",
    (host) => {
      const [screen, print] = read("styles/title-bar.css").split("@media print");
      expect(declarationsFor(screen, (s) => s === host)).toContain("contain: paint");
      expect(declarationsFor(print, (s) => s.endsWith(host))).toContain("contain: none");
    },
  );
});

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

  /** A rule for the cells or rows of a document table; the frontmatter block is a table of its own kind. */
  const styleTable = (selector: string) =>
    selector.startsWith(".markdown-body") &&
    !selector.includes(".frontmatter-table") &&
    // `declarationsFor` splits on commas, so `:is(th, td)` arrives as `:is(th`.
    /(\btr|\bth|\btd\)?)(:[\w-]+(\([^)]*\))?)*$/.test(selector);

  it("draws a table with a line under each row, and no grid or stripes", () => {
    const cells = declarationsFor(markdown, (s) => s === ".markdown-body td");
    expect(cells).toMatch(/border-bottom:\s*1px solid var\(--color-border\)/);
    // The first column starts on the text's own edge.
    expect(cells).toMatch(/padding-inline:\s*0 /);
    const head = declarationsFor(markdown, (s) => s === ".markdown-body thead th");
    expect(head).toMatch(/border-bottom-width:\s*2px/);
    // The body's last row, never the header's: a table of a header alone keeps its line.
    const last =
      ".markdown-body table > :is(tbody, tfoot):last-child > tr:last-child > :is(th, td)";
    expect(markdown).toContain(`${last} {\n  border-bottom: none;`);
    const table = declarationsFor(everySheet, styleTable);
    expect(table).not.toMatch(/border(-(top|left|right|inline[\w-]*))?:\s*(?!none|0\b)/);
    expect(table).not.toMatch(/background[\w-]*:\s*(?!var\(--color-surface\))/);
  });

  it("frames a table that stands alone, and pads its cells on both sides", () => {
    const boxed = [
      [markdown, ".markdown-body .csv-table :is(th"],
      [read("styles/lightbox.css"), ".lightbox-overlay .lightbox-table :is(th"],
    ];
    for (const [css, selector] of boxed) {
      expect(declarationsFor(css, (s) => s === selector)).toMatch(/padding-inline:\s*1em/);
    }
    const frames = [
      [markdown, ".markdown-body .csv-table-wrapper"],
      [read("styles/lightbox.css"), ".lightbox-overlay .lightbox-table table"],
    ];
    for (const [css, selector] of frames) {
      expect(declarationsFor(css, (s) => s === selector)).toMatch(/border:\s*1px solid/);
    }
    // Lower than either, so the padding above wins wherever its rule sits.
    expect(markdown).toContain(".markdown-body :where(th, td):last-child");
  });

  it("draws a quote with a line on its leading edge and no fill, apart from a callout", () => {
    // Every rule for a quote, in any sheet: a second one could fill it again.
    const quote = declarationsFor(everySheet, (s) => /\.markdown-body.*\bblockquote$/.test(s));
    expect(quote).toMatch(/border-inline-start:\s*\dpx solid var\(--color-border\)/);
    expect(quote).not.toContain("background");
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
