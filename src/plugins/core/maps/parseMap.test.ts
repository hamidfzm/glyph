import { feature } from "topojson-client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_POSITIONS, MAX_SHAPES, parseMap } from "./parseMap";

// The real converter, watched: an oversized topology must never reach it.
vi.mock("topojson-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("topojson-client")>();
  return { ...actual, feature: vi.fn(actual.feature) };
});

beforeEach(() => {
  vi.mocked(feature).mockClear();
});

const parse = (source: unknown) => parseMap(JSON.stringify(source));

const SQUARE = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 0],
];
const POINT = { type: "Point", coordinates: [10, 20] };
const POINT_SHAPE = { kind: "point", at: [10, 20] };

describe("parseMap", () => {
  it.each([
    ["Point", POINT.coordinates, [POINT_SHAPE]],
    ["MultiPoint", [POINT.coordinates], [POINT_SHAPE]],
    ["LineString", SQUARE, [{ kind: "line", path: SQUARE }]],
    ["MultiLineString", [SQUARE], [{ kind: "line", path: SQUARE }]],
    ["Polygon", [SQUARE, SQUARE], [{ kind: "area", rings: [SQUARE, SQUARE] }]],
    ["MultiPolygon", [[SQUARE]], [{ kind: "area", rings: [SQUARE] }]],
  ])("reads a %s", async (type, coordinates, shapes) => {
    expect(await parse({ type, coordinates })).toEqual(shapes);
  });

  it("reads features, collections of them, and geometry collections, in order", async () => {
    const line = { type: "LineString", coordinates: SQUARE };
    const shapes = await parse({
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: null, geometry: POINT },
        { type: "Feature", geometry: { type: "GeometryCollection", geometries: [line, POINT] } },
      ],
    });
    expect(shapes.map((shape) => shape.kind)).toEqual(["point", "line", "point"]);
  });

  it("skips a feature that says it has no place", async () => {
    const features = [
      { type: "Feature", geometry: null },
      { type: "Feature", geometry: POINT },
    ];
    expect(await parse({ type: "FeatureCollection", features })).toEqual([POINT_SHAPE]);
  });

  it("skips a topology's geometry that says it has no place", async () => {
    const topology = {
      type: "Topology",
      arcs: [],
      objects: { nowhere: { type: null }, place: { type: "Point", coordinates: [10, 20] } },
    };
    expect(await parse(topology)).toEqual([POINT_SHAPE]);
  });

  it("skips a no-place geometry however deep in a topology's collections", async () => {
    const collection = (geometries: unknown[]) => ({ type: "GeometryCollection", geometries });
    const place = { type: "Point", coordinates: [10, 20] };
    const topology = {
      type: "Topology",
      arcs: [],
      objects: { all: collection([collection([{ type: null }, place])]) },
    };
    expect(await parse(topology)).toEqual([POINT_SHAPE]);
  });

  it("drops the altitude", async () => {
    expect(await parse({ type: "Point", coordinates: [10, 20, 300] })).toEqual([POINT_SHAPE]);
  });

  it("reads every object of a quantized topology", async () => {
    const shapes = await parse({
      type: "Topology",
      transform: { scale: [0.5, 0.5], translate: [10, 20] },
      objects: {
        area: { type: "Polygon", arcs: [[0]] },
        place: { type: "Point", coordinates: [2, 2] },
      },
      arcs: [
        [
          [0, 0],
          [2, 0],
          [0, 2],
          [-2, -2],
        ],
      ],
    });
    expect(feature).toHaveBeenCalledTimes(2);
    expect(shapes).toEqual([
      {
        kind: "area",
        rings: [
          [
            [10, 20],
            [11, 20],
            [11, 21],
            [10, 20],
          ],
        ],
      },
      { kind: "point", at: [11, 21] },
    ]);
  });

  it.each([
    ["empty text", ""],
    ["text that is not JSON", "{ type: Point }"],
    ["null", "null"],
    ["a list", "[]"],
    ["an unknown type", '{"type":"Circle","coordinates":[0,0]}'],
    ["a type from Object's own properties", '{"type":"constructor"}'],
    ["a feature without a geometry", '{"type":"Feature"}'],
    ["a collection without features", '{"type":"FeatureCollection"}'],
    ["a collection with nothing in it", '{"type":"FeatureCollection","features":[]}'],
    ["a point with no coordinates", '{"type":"Point"}'],
    ["a point with one coordinate", '{"type":"Point","coordinates":[1]}'],
    ["coordinates as text", '{"type":"Point","coordinates":["1","2"]}'],
    ["a number too large to hold", '{"type":"Point","coordinates":[1e999,0]}'],
    ["projected coordinates", '{"type":"Point","coordinates":[500000,4649776]}'],
    ["a line of one position", '{"type":"LineString","coordinates":[[0,0]]}'],
    ["a ring of two positions", '{"type":"Polygon","coordinates":[[[0,0],[1,1]]]}'],
    ["a polygon without a ring", '{"type":"Polygon","coordinates":[]}'],
    ["a topology without objects", '{"type":"Topology","arcs":[]}'],
    ["a topology without arcs", '{"type":"Topology","objects":{}}'],
    [
      "a topology with an object that is nothing",
      '{"type":"Topology","arcs":[],"objects":{"a":null}}',
    ],
    [
      "a topology with a geometry of a type it misspells",
      '{"type":"Topology","arcs":[[[0,0],[1,1]]],"objects":{"good":{"type":"LineString","arcs":[0]},"bad":{"type":"LineStrng","arcs":[0]}}}',
    ],
    [
      "a topology with a misspelt type inside a collection",
      '{"type":"Topology","arcs":[[[0,0],[1,1]]],"objects":{"all":{"type":"GeometryCollection","geometries":[{"type":"LineString","arcs":[0]},{"type":"Pont","coordinates":[0,0]}]}}}',
    ],
    [
      "a topology naming an arc by a word",
      '{"type":"Topology","arcs":[[[0,0],[1,1]]],"objects":{"a":{"type":"LineString","arcs":["first"]}}}',
    ],
    [
      "a topology naming half an arc",
      '{"type":"Topology","arcs":[[[0,0],[1,1]]],"objects":{"a":{"type":"LineString","arcs":[0.5]}}}',
    ],
    [
      "a topology whose transform is not numbers",
      '{"type":"Topology","transform":{"scale":["a","b"],"translate":[0,0]},"arcs":[[[0,0],[1,1]]],"objects":{"a":{"type":"LineString","arcs":[0]}}}',
    ],
    [
      "a topology naming an arc it lacks",
      '{"type":"Topology","arcs":[],"objects":{"a":{"type":"LineString","arcs":[7]}}}',
    ],
  ])("refuses %s", async (_, code) => {
    await expect(parseMap(code)).rejects.toThrow();
  });

  it("refuses the whole source when one feature of many is broken", async () => {
    const features = [
      { type: "Feature", geometry: POINT },
      { type: "Feature", geometry: { type: "Point", coordinates: [0, 120] } },
    ];
    await expect(parse({ type: "FeatureCollection", features })).rejects.toThrow();
  });

  it.each([
    ["longitude", [360, 0], [360.1, 0]],
    ["latitude", [0, 90], [0, 90.1]],
    ["a western longitude", [-360, 0], [-360.1, 0]],
    ["a southern latitude", [0, -90], [0, -90.1]],
  ])("reads %s up to the edge of the range, and refuses it past the edge", async (_, at, past) => {
    expect(await parse({ type: "Point", coordinates: at })).toEqual([{ kind: "point", at }]);
    await expect(parse({ type: "Point", coordinates: past })).rejects.toThrow();
  });

  it("draws as many points as the shape limit, and refuses one more", async () => {
    const points = (length: number) => ({
      type: "MultiPoint",
      coordinates: Array.from({ length }, (_, i) => [i / length, 0]),
    });
    expect(await parse(points(MAX_SHAPES))).toHaveLength(MAX_SHAPES);
    await expect(parse(points(MAX_SHAPES + 1))).rejects.toThrow("too many shapes");
  });

  it("draws a line right at the size limit, and refuses one position more", async () => {
    const line = (length: number) => ({
      type: "LineString",
      coordinates: Array.from({ length }, (_, i) => [i / length, 0]),
    });
    expect(await parse(line(MAX_POSITIONS))).toHaveLength(1);
    await expect(parse(line(MAX_POSITIONS + 1))).rejects.toThrow("too many positions");
  });

  it("refuses a small topology that repeats one arc into millions of positions", async () => {
    const arc = Array.from({ length: 2000 }, (_, i) => [i / 2000, 0]);
    const mentions = Array.from({ length: 2000 }, () => 0);
    const topology = {
      type: "Topology",
      objects: {
        // Forwards, backwards, and nested in a collection.
        line: { type: "LineString", arcs: mentions },
        back: { type: "MultiLineString", arcs: [[-1], [-1]] },
        nested: { type: "GeometryCollection", geometries: [{ type: "LineString", arcs: [0] }] },
      },
      arcs: [arc],
    };
    expect(JSON.stringify(topology).length).toBeLessThan(50_000);
    await expect(parse(topology)).rejects.toThrow("too many positions");
    expect(feature).not.toHaveBeenCalled();
  });

  it("refuses nesting deeper than the stack instead of crashing", async () => {
    const depth = 20_000;
    const code = `${'{"type":"GeometryCollection","geometries":['.repeat(depth)}${"]}".repeat(depth)}`;
    await expect(parseMap(code)).rejects.toThrow();
  });
});
