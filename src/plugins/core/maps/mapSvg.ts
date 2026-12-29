import type { MapShape, Position } from "./parseMap";

const SVG_NS = "http://www.w3.org/2000/svg";
const WIDTH = 720;
const HEIGHT = 400;
const PADDING = 24;
const POINT_RADIUS = 6;
// How close a map may start out, so a lone point does not zoom in forever.
// Web map zoom levels double from a 256 pixel world.
export const MAX_START_ZOOM = 14;
const MAX_SCALE = 256 * 2 ** MAX_START_ZOOM;
// Where the Web Mercator square ends.
const MERCATOR_LATITUDE = 85.0511287798;

// The light palette from docs/brand.md, for the still render a PDF, an exported
// website and a print from the dark theme get: it stands outside `.glyph-map`,
// so maps.css leaves it alone. Inside a map block (the app's page, a print
// from the light theme, HTML and EPUB exports) maps.css puts the theme's
// colors over these.
const GROUND = "#f6f7fa";
const ACCENT = "#2f4fe0";

/** Web Mercator, the projection the live map uses, with the world one unit wide. */
function project([lng, lat]: Position): [x: number, y: number] {
  const clamped = Math.max(-MERCATOR_LATITUDE, Math.min(MERCATOR_LATITUDE, lat));
  const angle = Math.PI / 4 + (clamped * Math.PI) / 360;
  return [lng / 360, -Math.log(Math.tan(angle)) / (2 * Math.PI)];
}

function positionsOf(shape: MapShape): Position[] {
  if (shape.kind === "point") return [shape.at];
  return shape.kind === "line" ? shape.path : shape.rings.flat();
}

/** Projects positions into the drawing, with every shape in view and centered. */
function fitToDrawing(shapes: MapShape[]): (position: Position) => [x: string, y: string] {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const shape of shapes) {
    for (const position of positionsOf(shape)) {
      const [x, y] = project(position);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const scale = Math.min(
    (WIDTH - 2 * PADDING) / (right - left),
    (HEIGHT - 2 * PADDING) / (bottom - top),
    MAX_SCALE,
  );
  return (position) => {
    const [x, y] = project(position);
    const drawnX = WIDTH / 2 + (x - (left + right) / 2) * scale;
    const drawnY = HEIGHT / 2 + (y - (top + bottom) / 2) * scale;
    return [drawnX.toFixed(1), drawnY.toFixed(1)];
  };
}

function svgElement(tag: string, attributes: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
  return el;
}

/** The shapes as a still drawing on a plain ground: on paper, in files, and until a map is live. */
export function createMapSvg(shapes: MapShape[], label: string): SVGElement {
  const toDrawing = fitToDrawing(shapes);
  const pathData = (positions: Position[]) =>
    `M${positions.map((position) => toDrawing(position).join(" ")).join("L")}`;

  const draw = (shape: MapShape): SVGElement => {
    const stroke = { stroke: ACCENT, "stroke-width": 2, "stroke-linejoin": "round" };
    if (shape.kind === "point") {
      const [cx, cy] = toDrawing(shape.at);
      const circle = { class: "glyph-map-area", cx, cy, r: POINT_RADIUS };
      return svgElement("circle", { ...circle, ...stroke, fill: ACCENT, "fill-opacity": 0.2 });
    }
    if (shape.kind === "line") {
      const d = pathData(shape.path);
      return svgElement("path", { class: "glyph-map-line", d, ...stroke, fill: "none" });
    }
    const d = shape.rings.map((ring) => `${pathData(ring)}Z`).join("");
    return svgElement("path", {
      class: "glyph-map-area",
      d,
      ...stroke,
      fill: ACCENT,
      "fill-opacity": 0.2,
      // Inner rings are holes, whichever way they wind.
      "fill-rule": "evenodd",
    });
  };

  const svg = svgElement("svg", {
    viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
    role: "img",
    "aria-label": label,
  });
  svg.append(
    svgElement("rect", {
      class: "glyph-map-ground",
      width: WIDTH,
      height: HEIGHT,
      rx: 8,
      fill: GROUND,
    }),
    ...shapes.map(draw),
  );
  return svg;
}
