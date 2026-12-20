import { describe, expect, it } from "vitest";
import { createMapSvg } from "./mapSvg";
import type { MapShape, Position } from "./parseMap";

const SQUARE: Position[] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];

/** The numbers of every drawn path, as [x, y] pairs. */
function drawnPositions(svg: SVGElement): number[][] {
  return Array.from(svg.querySelectorAll("path")).flatMap((path) =>
    Array.from((path.getAttribute("d") ?? "").matchAll(/([-\d.]+) ([-\d.]+)/g), ([, x, y]) => [
      Number(x),
      Number(y),
    ]),
  );
}

describe("createMapSvg", () => {
  it("names itself for a screen reader, whatever the label holds", () => {
    const svg = createMapSvg([{ kind: "point", at: [0, 0] }], '"><b>Map</b>');
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe('"><b>Map</b>');
    expect(svg.querySelector("b")).toBeNull();
  });

  it("fits the shapes in the drawing, north up and east to the right", () => {
    const positions = drawnPositions(createMapSvg([{ kind: "area", rings: [SQUARE] }], "Map"));
    const [southWest, southEast, northEast] = positions;
    expect(southEast[0]).toBeGreaterThan(southWest[0]);
    expect(northEast[1]).toBeLessThan(southEast[1]);
    // The tighter side touches the 24 px padding of the 400 px height.
    expect(southWest[1]).toBe(376);
    expect(northEast[1]).toBe(24);
    for (const [x] of positions) {
      expect(x).toBeGreaterThanOrEqual(24);
      expect(x).toBeLessThanOrEqual(696);
    }
  });

  it("centers a lone point instead of zooming in on it forever", () => {
    const circle = createMapSvg([{ kind: "point", at: [13.4, 52.5] }], "Map").querySelector(
      "circle",
    );
    expect([circle?.getAttribute("cx"), circle?.getAttribute("cy")]).toEqual(["360.0", "200.0"]);
  });

  it("draws the poles at the edge of the projection, not at infinity", () => {
    const line: MapShape = {
      kind: "line",
      path: [
        [0, -90],
        [0, 90],
      ],
    };
    expect(drawnPositions(createMapSvg([line], "Map"))).toEqual([
      [360, 376],
      [360, 24],
    ]);
  });

  it("leaves an inner ring open as a hole, and a line unfilled", () => {
    const hole: Position[] = SQUARE.map(([x, y]) => [4 + x / 10, 4 + y / 10]);
    const shapes: MapShape[] = [
      { kind: "area", rings: [SQUARE, hole] },
      { kind: "line", path: SQUARE },
    ];
    const [area, line] = Array.from(createMapSvg(shapes, "Map").querySelectorAll("path"));
    expect(area.getAttribute("fill-rule")).toBe("evenodd");
    expect(area.getAttribute("d")?.match(/M/g)).toHaveLength(2);
    expect(line.getAttribute("fill")).toBe("none");
  });
});
