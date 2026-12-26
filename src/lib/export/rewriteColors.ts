// html2canvas reads a color from these properties, a gradient's stops among
// them, and parses only the rgb and hsl forms: any other throws, and the whole
// capture with it. A mixed color computes to `color(srgb ...)`, and a
// document's own style can name any space.
export const COLOR_PROPERTIES = [
  "color",
  "background-color",
  "background-image",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "box-shadow",
  "list-style-image",
  "text-shadow",
  "text-decoration-color",
  "-webkit-text-stroke-color",
];

// An image's address first, to leave it as it is: it is the document's to
// write, and may read as a color. A computed color is flat: `calc()` and the
// colors a mix names are resolved.
const ADDRESS_OR_COLOR =
  /url\((?:"(?:[^"\\]|\\.)*"|[^)]*)\)|\b(?:color|lab|lch|oklab|oklch)\([^()]*\)/g;

// Unlikely to be asked for, and no harm if it is: that color stays as it was.
const NO_COLOR = "#010203";

/** The color as the browser paints it, read back from a pixel. */
function paintedColor(ctx: CanvasRenderingContext2D, color: string): string {
  ctx.fillStyle = NO_COLOR;
  ctx.fillStyle = color;
  // A canvas keeps its fill at a color it cannot read. Left as it is, that one
  // fails the capture, which beats painting the block in another color.
  if (ctx.fillStyle === NO_COLOR) return color;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgba(${r}, ${g}, ${b}, ${a / 255})`;
}

/**
 * Rewrite every color html2canvas cannot parse, on the capture's clone and on
 * the page around it (whose background it reads too), as the rgb one the
 * browser paints.
 */
export function rewriteColors(doc: Document, clone: HTMLElement): void {
  // The clone lives in html2canvas's iframe, which always has a window.
  const view = doc.defaultView!;
  const nodes = [doc.documentElement, doc.body, clone, ...clone.querySelectorAll<HTMLElement>("*")];
  const painted = new Map<string, string>();
  let ctx: CanvasRenderingContext2D | undefined;
  const repaint = (found: string) => {
    if (found.startsWith("url(")) return found;
    if (!ctx) {
      const canvas = doc.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      // A 2D context is never refused for one pixel.
      ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    }
    if (!painted.has(found)) painted.set(found, paintedColor(ctx, found));
    return painted.get(found)!;
  };
  // All reads before any write, so the clone restyles once, not per node.
  const rewrites = nodes.flatMap((node) => {
    const style = view.getComputedStyle(node);
    return COLOR_PROPERTIES.map((property) => {
      const value = style.getPropertyValue(property);
      return { node, property, value, plain: value.replace(ADDRESS_OR_COLOR, repaint) };
    }).filter(({ value, plain }) => plain !== value);
  });
  for (const { node, property, plain } of rewrites) {
    node.style.setProperty(property, plain, "important");
  }
}
