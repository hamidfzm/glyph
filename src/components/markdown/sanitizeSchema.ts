import { defaultSchema } from "rehype-sanitize";

// Inline SVG drawing primitives that are safe to render from markdown. We keep
// out anything that can smuggle behaviour: <foreignObject> (arbitrary HTML),
// <script>, <style> (CSS injection), <a>/<use href> (external refs), and
// <animate>/<set> (attribute injection). <image> is allowed; SvgImage drops
// every scheme except http(s) before resolving relative paths (#460).
const svgTagNames = [
  "svg",
  "g",
  "defs",
  "title",
  "desc",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "linearGradient",
  "radialGradient",
  "stop",
  "marker",
  "symbol",
  "clipPath",
  "image",
];

// Geometry + paint attributes shared by the SVG elements above. hast-util-sanitize
// matches property-information's camelCased SVG property names, so these follow
// that casing (e.g. `stroke-width` -> `strokeWidth`, `viewBox` stays `viewBox`),
// not the raw attribute spelling.
const svgCommonAttributes = [
  "id",
  "transform",
  "opacity",
  "color",
  // paint
  "fill",
  "fillOpacity",
  "fillRule",
  "clipRule",
  "clipPath",
  "stroke",
  "strokeWidth",
  "strokeLinecap",
  "strokeLinejoin",
  "strokeDasharray",
  "strokeDashoffset",
  "strokeOpacity",
  "strokeMiterlimit",
  // geometry
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "dx",
  "dy",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "fx",
  "fy",
  "width",
  "height",
  "points",
  "d",
  "offset",
  // text
  "textAnchor",
  "dominantBaseline",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "letterSpacing",
];

const svgAttributes: Record<string, string[]> = {
  svg: [
    "className",
    "viewBox",
    "preserveAspectRatio",
    "xmlns",
    "ariaHidden",
    "role",
    ...svgCommonAttributes,
  ],
  g: svgCommonAttributes,
  defs: svgCommonAttributes,
  title: [],
  desc: [],
  path: svgCommonAttributes,
  rect: svgCommonAttributes,
  circle: svgCommonAttributes,
  ellipse: svgCommonAttributes,
  line: svgCommonAttributes,
  polyline: svgCommonAttributes,
  polygon: svgCommonAttributes,
  text: svgCommonAttributes,
  tspan: svgCommonAttributes,
  linearGradient: ["gradientUnits", "gradientTransform", "spreadMethod", ...svgCommonAttributes],
  radialGradient: ["gradientUnits", "gradientTransform", "spreadMethod", ...svgCommonAttributes],
  stop: ["stopColor", "stopOpacity", ...svgCommonAttributes],
  marker: [
    "markerWidth",
    "markerHeight",
    "markerUnits",
    "refX",
    "refY",
    "orient",
    "viewBox",
    ...svgCommonAttributes,
  ],
  symbol: ["viewBox", "preserveAspectRatio", ...svgCommonAttributes],
  clipPath: ["clipPathUnits", ...svgCommonAttributes],
  image: ["href", "xLinkHref", "preserveAspectRatio", ...svgCommonAttributes],
};

// Allowlist for raw HTML in markdown, including documents opened from a shared
// link in the web viewer. It strips <script>, on* handlers, and javascript:
// URLs (defaultSchema's behaviour) and, `accessKey` and `name` aside, only
// widens the allowlist to the GitHub-style elements/attributes README authors
// actually use, plus static inline SVG (see `svgTagNames`).
//
// `style` is intentionally allowed: badges and centered headers in GitHub
// READMEs frequently rely on inline style. Its reach in the web viewer is
// bounded there (CSP, paint containment) and accepted in the threat model, and
// `rehypeLayoutLimit` then drops what could keep the layout busy.
export const markdownSanitizeSchema = {
  ...defaultSchema,
  // xlink:href needs its own protocol entry or it would bypass URL filtering.
  protocols: {
    ...defaultSchema.protocols,
    xLinkHref: ["http", "https"],
    // `poster` is not in the default protocol list, and the website export is a
    // bare unified pipeline with no url transform of its own, so without this a
    // `file:` poster would survive verbatim into a published page.
    poster: ["http", "https"],
  },
  // Disable id/name namespacing. The default schema rewrites these by
  // prepending `user-content-`, but remark-gfm v4 already emits footnote
  // ids with that prefix (`user-content-fn-1`). The double-prefix breaks
  // footnote `[^1]` navigation because the href stays `#user-content-fn-1`
  // while the target id becomes `#user-content-user-content-fn-1`.
  // A document's ids therefore share the page with the host's own: the
  // viewers' own styles and lookups go through references or structure, not a
  // bare id. (Mermaid's renderer still looks up its own ids, so a document can
  // break a diagram's render, which then falls back to its source.)
  clobberPrefix: "",
  clobber: [],
  // Disallowed elements are unwrapped by default; foreignObject carries
  // arbitrary HTML children that must not leak into the svg as stray DOM.
  // rehype's default strip is the static ["script"], listed inline (like `div`
  // below) so there's no dead `?? []` fallback branch.
  strip: ["script", "foreignObject"],
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "kbd",
    "sub",
    "sup",
    "details",
    "summary",
    "video",
    "audio",
    "source",
    ...svgTagNames,
  ],
  attributes: {
    ...defaultSchema.attributes,
    // `accesskey` would bind a document's link to a keyboard accelerator. A
    // named <img> replaces the `document` property of that name, and of its id
    // (so a prefix on `name` would not do): `name` stays only on <a> and
    // <details> below, which `document` does not expose.
    "*": [
      /* v8 ignore next -- the `?.`/`?? []` fallbacks only satisfy the optional types; rehype-sanitize's default schema always lists "*" */
      ...(defaultSchema.attributes?.["*"] ?? []).filter(
        (attribute) => attribute !== "accessKey" && attribute !== "name",
      ),
      "align",
      "style",
      "className",
      "dir",
    ],
    // Plain `className` (first entry wins in hast-util-sanitize) overrides the
    // default `[className, data-footnote-backref]` allowlist so wikilink
    // classes survive sanitization. `name` stays for `<a name="section">`
    // anchors, which a browser still scrolls to in an exported page.
    a: [
      "className",
      ...(defaultSchema.attributes?.a ?? []),
      "name",
      "dataWikilink",
      "dataWikilinkPath",
      "dataWikilinkHeading",
      "dataWikilinkBroken",
    ],
    // Note-embed placeholder emitted by remarkWikilink; EmbedComponent reads
    // these to load and render the target inline. rehype's default `div`
    // attributes are the static microdata pair below, so we list them inline
    // rather than spread `defaultSchema.attributes?.div`, whose `?.`/`?? []`
    // fallbacks would be dead branches (attributes and div are always defined).
    div: [
      "itemScope",
      "itemType",
      "dataEmbedTarget",
      "dataEmbedPath",
      "dataEmbedHeading",
      "dataEmbedBroken",
      "dataEmbedPending",
    ],
    img: [...(defaultSchema.attributes?.img ?? []), "align", "width", "height"],
    // `name` groups <details> so that opening one closes the others.
    details: [...(defaultSchema.attributes?.details ?? []), "open", "name"],
    // Neither `autoplay` nor `preload`: opening a document must never start
    // playback, or a remote fetch, without a user gesture. Both renderers set
    // `preload="none"` and `controls` themselves.
    video: ["src", "controls", "width", "height", "poster", "loop", "muted"],
    audio: ["src", "controls", "loop", "muted"],
    source: ["src", "type"],
    ...svgAttributes,
  },
};
