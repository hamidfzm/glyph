// html2canvas reads a color from these properties and parses only the rgb and
// hsl forms: any other throws, and the whole capture with it. A mixed color
// computes to `color(srgb ...)`, and a document's own style can name any space.
const COLOR_PROPERTIES = [
  "color",
  "background-color",
  "background-image",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "box-shadow",
  "text-shadow",
  "text-decoration-color",
  "-webkit-text-stroke-color",
];

// A computed color is flat: `calc()` and the colors a mix names are resolved.
const UNPARSED_COLOR = /\b(?:color|lab|lch|oklab|oklch)\([^()]*\)/g;

/** The color as the browser paints it, read back from a pixel. */
function paintedColor(ctx: CanvasRenderingContext2D, color: string): string {
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = color;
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
  const repaint = (color: string) => {
    // A 2D context is never refused for a canvas of one pixel.
    ctx ??= doc.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    if (!painted.has(color)) painted.set(color, paintedColor(ctx, color));
    return painted.get(color)!;
  };
  // All reads before any write, so the clone restyles once, not per node.
  const rewrites = nodes.flatMap((node) => {
    const style = view.getComputedStyle(node);
    return COLOR_PROPERTIES.map((property) => {
      const value = style.getPropertyValue(property);
      // An image's address is the document's to write, and may read as a color.
      const plain = value.includes("url(") ? value : value.replace(UNPARSED_COLOR, repaint);
      return { node, property, value, plain };
    }).filter(({ value, plain }) => plain !== value);
  });
  for (const { node, property, plain } of rewrites) {
    node.style.setProperty(property, plain, "important");
  }
}
