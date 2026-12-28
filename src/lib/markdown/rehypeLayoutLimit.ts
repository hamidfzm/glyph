// How many elements with costly layout may nest. An engine can lay the content
// of each out several times over, so the time multiplies per level: three around
// 20 KB of text take WebKit under a second, four take it several.
export const MAX_LAYOUTS = 3;

// The styles that were found to stay cheap at any depth, alone and together, by
// nesting random mixes of them in Chromium and WebKit. A list of the costly ones
// would never be complete: columns, grids, sticky boxes, aspect ratios and
// percentage paddings are only those found.
const ANY_VALUE =
  /^(?:(?:-webkit-)?background|-webkit-text-fill|border(?!.*radius)|box-(?:shadow|sizing)|(?:page-)?break-(?:after|before|inside)|color|column-(?:fill|gap|rule|span)|cursor|direction|fill|font|hyphens|letter-spacing|line-height|list-style|opacity|outline|overflow-wrap|stop|stroke|text-(?:align|anchor|decoration|overflow|shadow|transform|underline)|vertical-align|visibility|white-space|word-(?:break|spacing|wrap)|z-index)(?:-[a-z-]+)?$/;
const LENGTHS =
  /^(?:gap|text-indent|(?:max-|min-)?(?:height|width)|(?:margin|padding)(?:-(?:top|right|bottom|left|(?:block|inline)(?:-(?:end|start))?))?)$/;
const WIDTH = /^(?:max-)?width$/;
const OVERFLOW =
  /^(?:auto|clip|hidden|inherit|initial|scroll|unset|visible)(?: +(?:auto|clip|hidden|scroll|visible))?$/;
const KEYWORDS: Record<string, RegExp> = {
  "align-items": /^(?:baseline|center|end|flex-end|flex-start|start|stretch)$/,
  display: /^(?:block|flex|inline|inline-block|none)$/,
  "flex-wrap": /^(?:nowrap|wrap)$/,
  float: /^(?:left|none|right)$/,
  "justify-content": /^(?:center|end|flex-end|flex-start|space-around|space-between|start)$/,
  // Only these: WebKit has values that make columns.
  overflow: OVERFLOW,
  "overflow-x": OVERFLOW,
  "overflow-y": OVERFLOW,
  position: /^(?:relative|static)$/,
  "text-wrap": /^(?:nowrap|wrap)$/,
};
// A percentage is resolved against the parent, which is what costs; `inherit` can
// stand for one.
const LENGTH = /^(?:auto|none|-?[\d.]+(?:ch|em|pt|px|rem)?)$/;
const PERCENTAGE = /^[\d.]+%$/;

// The other properties a document has a use for. Each counts as a costly layout,
// and one that is in no list here is never kept. Columns are left out on purpose,
// whatever an engine calls them: Chromium can take seconds to lay a few KB out in
// them, by what they hold and not by how deep it nests. So are vertical text and
// balanced lines, which cost WebKit as much and reach every level below. So are
// custom properties: the app's own classes read some, and `--spacing:1%` makes a
// percentage padding of each `p-4` below it.
const COUNTED =
  /^(?:align-(?:content|items|self)|aspect-ratio|border-(?:[a-z-]+-)?radius|bottom|caption-side|clear|clip-path|display|filter|flex(?:-(?:basis|direction|flow|grow|shrink|wrap))?|float|grid(?:-[a-z-]+)?|image-rendering|inset(?:-[a-z-]+)?|justify-(?:content|items|self)|left|mix-blend-mode|object-(?:fit|position)|order|place-(?:content|items|self)|pointer-events|position|right|row-gap|scroll-margin(?:-[a-z-]+)?|tab-size|table-layout|top|transform(?:-origin)?|unicode-bidi|user-select|zoom)$/;

// The functions that stand for any value.
const STAND_IN = /(?:^|[^\w-])(?:attr|env|if|inherit|var|--[\w-]*)\(/i;
const RASTER = /^image\/(?:avif|bmp|gif|jpe?g|png|webp)[;,]/i;

/**
 * Whether what a value costs cannot be told from it. An escape can spell such a
 * function. Of `data:` URLs only the types above are kept. A URL may hold tabs.
 */
function isOpaque(value: string): boolean {
  if (STAND_IN.test(value) || (value.includes("\\") && value.includes("("))) return true;
  const [, ...data] = value.replace(/[\t\n\r]/g, "").split(/data:/i);
  return data.some((rest) => !RASTER.test(rest));
}

// SVG reads most attributes as styles. These hold text, a name or a link.
const TEXT_ATTRIBUTE = /^(?:alt|aria|cite|data|href|id$|label|name$|src|summary|title|xLinkHref)/;

// A string or a URL that every parser ends in the same place.
const PLAIN = String.raw`"[^"\\()\n\r\f\u2028\u2029]*"|'[^'\\()\n\r\f\u2028\u2029]*'|url\([^"'()\\]*\)`;
const QUOTED = new RegExp(PLAIN, "gi");
const DECLARATIONS = new RegExp(`(?:${PLAIN}|[^;])+`, "gi");

/**
 * Whether a browser and React's style parser both end this declaration where it
 * ends here. They do not agree on a bracket in a string, or on one left open, and
 * could then read what follows as another declaration.
 */
function isWhole(declaration: string): boolean {
  const bare = declaration.replace(QUOTED, " ");
  if (/["'{}]/.test(bare) || (bare.length < declaration.length && bare.includes("\\")))
    return false;
  let open = 0;
  for (const char of bare) {
    if (char === "(") open++;
    if (char === ")" && --open < 0) return false;
  }
  return open === 0;
}

const BACKGROUND = /^\s*(?:-webkit-)?background(?:-clip)?\s*:/i;
// A function that is not known might stand for the word, and an escape can spell it.
const PLAIN_FUNCTION =
  /^(?:calc|clamp|color(?:-mix)?|hsla?|hwb|image-set|lab|lch|light-dark|max|min|oklab|oklch|rgba?|url|(?:-webkit-)?(?:repeating-)?(?:conic|linear|radial)-gradient)\($/i;

/**
 * Whether a background might be clipped to the text. Chromium then paints what is
 * in the element several times over per table in it.
 */
function mayClipText(declaration: string): boolean {
  if (!BACKGROUND.test(declaration)) return false;
  const bare = declaration.replace(QUOTED, " ");
  const functions = bare.match(/[\w-]+\(?|\(/g)?.filter((word) => word.endsWith("(")) ?? [];
  return (
    /[^\w-]text(?![\w-])|\\/i.test(bare) || functions.some((name) => !PLAIN_FUNCTION.test(name))
  );
}

// Classes of the app's own, which a document can name: layout utilities, and the
// parts of the window, of KaTeX and of Leaflet by their prefix.
// nestingDepth.spec.ts holds the stylesheets against this.
export const APP_CLASS =
  /^!?(?:\[|(?:absolute|backdrop-filter|blur|contents|filter|fixed|flex|grid|grow|inline-flex|sepia|shrink|sticky|table)$|(?:flex|grid|grow|h|max-h|max-w|min-h|min-w|shrink|w)-|(?:ai|brace|cd|cm|code|command|csv|drag|editor|frontmatter|glyph|halfarrow|heading|image|katex|leaflet|lightbox|lvml|markdown-(?:alert-title|body|embed_)|mode|nb|notebook|outline|preview|prompt|rounded|search|settings|sidebar|spellcheck|sr|status|tab|table|tag|vlist|window|workspace)(?:-|_|$))/;

type Cost = "none" | "layout" | "refused";

/** What one declaration costs. */
export function costOf(declaration: string): Cost {
  const written = declaration.toLowerCase();
  // Half a comment would hide where a declaration starts.
  if (/\/\*|\*\//.test(written) || isOpaque(written) || !isWhole(written)) return "refused";
  const colon = written.indexOf(":");
  if (colon < 0) return "none";
  const name = written.slice(0, colon).trim();
  const value = written
    .slice(colon + 1)
    .replace(/!\s*important\s*$/, "")
    .trim();
  const isCheap = (part: string) =>
    LENGTH.test(part) || (WIDTH.test(name) && PERCENTAGE.test(part));
  if (ANY_VALUE.test(name)) return "none";
  if (Object.hasOwn(KEYWORDS, name) && KEYWORDS[name].test(value)) return "none";
  if (LENGTHS.test(name)) return value.split(/\s+/).every(isCheap) ? "none" : "layout";
  return COUNTED.test(name) ? "layout" : "refused";
}

interface HastNode {
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const hasElements = (node: HastNode) => !!node.children?.some((child) => child.children);
/** An embed placeholder, which a whole note is mounted in. */
const isNote = (node: HastNode) => "dataEmbedTarget" in (node.properties ?? {});

/**
 * Drop the costly layout of an element nested in `MAX_LAYOUTS` others that have
 * one, and any property that is not known, wherever it is. Without it, 25 nested
 * grids or one box of columns keep the engine busy for good, and nothing can
 * interrupt a layout.
 *
 * Runs on what the document says, before plugins add their own markup. `start`
 * is how many the tree is mounted in, when it is mounted; each embed placeholder
 * is then told how many its note starts in, so notes that embed each other share
 * the limit.
 */
export function rehypeLayoutLimit({ start }: { start?: number } = {}) {
  return (tree: unknown) => {
    // A recursive walk would overflow on a deep tree.
    const queue = [{ node: tree as HastNode, outside: start ?? 0 }];
    for (const { node, outside } of queue) {
      const { properties = {}, children = [] } = node;
      let inside = outside;
      const keep = (cost: Cost) => {
        if (cost === "none") return true;
        if (cost === "refused" || outside >= MAX_LAYOUTS) return false;
        inside = outside + 1;
        return true;
      };
      for (const [name, value] of Object.entries(properties)) {
        if (name === "style" || TEXT_ATTRIBUTE.test(name)) continue;
        if (typeof value === "string" && isOpaque(value)) delete properties[name];
      }
      const { style, className } = properties;
      if (typeof style === "string") {
        const written = style.replace(/\/\*.*?(?:\*\/|$)/gs, "");
        const kept = (written.match(DECLARATIONS) ?? []).filter((one) => keep(costOf(one)));
        const isDeep = [node, ...children].some(isNote) || children.some(hasElements);
        // All of it, or the text could stay transparent.
        properties.style =
          isDeep && kept.some(mayClipText)
            ? ""
            : kept.join(";") + (kept.length > 0 && written.endsWith(";") ? ";" : "");
      }
      if (Array.isArray(className)) {
        properties.className = className.filter((name) =>
          keep(APP_CLASS.test(name) ? "layout" : "none"),
        );
      }
      for (const name of ["height", "width"]) {
        if (name in properties && !keep(costOf(`${name}:${properties[name]}`))) {
          delete properties[name];
        }
      }
      // WebKit measures what is in it again at every level.
      if (node.tagName === "ruby" && !keep("layout")) node.tagName = "span";
      if (start !== undefined && isNote(node)) {
        properties.dataEmbedLayouts = inside;
      }
      for (const child of children) queue.push({ node: child, outside: inside });
    }
  };
}
