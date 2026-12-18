// Turns a ```geojson or ```topojson source into the flat list of shapes both
// the live map and the exported drawing are made from.

/** Longitude, then latitude, in degrees, as GeoJSON orders them. */
export type Position = [lng: number, lat: number];

export type MapShape =
  | { kind: "point"; at: Position }
  | { kind: "line"; path: Position[] }
  | { kind: "area"; rings: Position[][] };

// TopoJSON rounds its coordinates, which can land a pole a hair past 90.
const MAX_LATITUDE = 90.000001;
const MAX_LONGITUDE = 360;
// Past these a pan takes longer than a third of a second: measured in WebKit,
// a step cost 0.9 s for one line of 250,000 positions and 2.8 s for 250,000
// points, each its own shape. A small TopoJSON source can name such a map,
// since each mention of an arc repeats every position in it.
export const MAX_POSITIONS = 100_000;
export const MAX_SHAPES = 10_000;

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  if (typeof value !== "object" || value === null) throw new Error("expected a GeoJSON object");
  return value as Json;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("expected a list");
  return value;
}

function position(value: unknown): Position {
  const [lng, lat] = list(value);
  // Coordinates out of range are in another projection, and would draw in the
  // wrong place. Written so a string, a NaN or an absent value fails too.
  const isOnMap =
    typeof lng === "number" &&
    typeof lat === "number" &&
    Math.abs(lng) <= MAX_LONGITUDE &&
    Math.abs(lat) <= MAX_LATITUDE;
  if (!isOnMap) throw new Error("expected a longitude and a latitude in degrees");
  return [lng, lat];
}

function path(value: unknown, minLength: number): Position[] {
  const positions = list(value).map(position);
  if (positions.length < minLength) throw new Error("too few positions");
  return positions;
}

function line(value: unknown): MapShape {
  return { kind: "line", path: path(value, 2) };
}

function area(value: unknown): MapShape {
  const rings = list(value).map((ring) => path(ring, 3));
  if (rings.length === 0) throw new Error("a polygon without a ring");
  return { kind: "area", rings };
}

function point(value: unknown): MapShape {
  return { kind: "point", at: position(value) };
}

function shapesOf(value: unknown): MapShape[] {
  const { type, geometry, features, geometries, coordinates } = record(value);
  switch (type) {
    case "FeatureCollection":
      return list(features).flatMap(shapesOf);
    case "Feature":
      // Null is how GeoJSON says a feature has no place.
      return geometry === null ? [] : shapesOf(geometry);
    case "GeometryCollection":
      // A null is a TopoJSON geometry with no place, as the converter hands it on.
      return list(geometries)
        .filter((geometry) => geometry !== null)
        .flatMap(shapesOf);
    case "Point":
      return [point(coordinates)];
    case "MultiPoint":
      return list(coordinates).map(point);
    case "LineString":
      return [line(coordinates)];
    case "MultiLineString":
      return list(coordinates).map(line);
    case "Polygon":
      return [area(coordinates)];
    case "MultiPolygon":
      return list(coordinates).map(area);
    default:
      throw new Error(`unknown GeoJSON type: ${String(type)}`);
  }
}

function size(shape: MapShape): number {
  if (shape.kind === "point") return 1;
  if (shape.kind === "line") return shape.path.length;
  return shape.rings.reduce((sum, ring) => sum + ring.length, 0);
}

function refuseOversized(positions: number, shapes = 0): void {
  if (positions > MAX_POSITIONS) throw new Error("too many positions to draw");
  if (shapes > MAX_SHAPES) throw new Error("too many shapes to draw");
}

/** How many positions the arcs `reference` names hold, mentions of one arc counted each time. */
function arcPositions(arcs: unknown[], reference: unknown): number {
  if (Array.isArray(reference)) {
    return reference.reduce<number>((sum, part) => sum + arcPositions(arcs, part), 0);
  }
  // A negative index is the arc `~index`, walked backwards.
  const index = Number(reference);
  return list(arcs[index < 0 ? ~index : index]).length;
}

// The converter turns a type it does not know into a shape with no place,
// which would leave it out of the map without a word.
const TOPOLOGY_TYPES: unknown[] = [
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
  "GeometryCollection",
  // TopoJSON's own way to say a geometry has no place.
  null,
];

function geometryPositions(arcs: unknown[], geometry: unknown): number {
  const { type, arcs: reference = [], geometries = [] } = record(geometry);
  if (!TOPOLOGY_TYPES.includes(type)) throw new Error(`unknown TopoJSON type: ${String(type)}`);
  return list(geometries).reduce<number>(
    (sum, part) => sum + geometryPositions(arcs, part),
    arcPositions(arcs, reference),
  );
}

async function topologyShapes(source: Json): Promise<MapShape[]> {
  // Checked and counted before the converter builds them.
  const arcs = list(source.arcs);
  const objects = Object.values(record(source.objects));
  refuseOversized(objects.reduce<number>((sum, part) => sum + geometryPositions(arcs, part), 0));
  const { feature } = await import("topojson-client");
  // The converter's types describe a valid topology. It throws on a broken
  // one, and shapesOf checks whatever it returns.
  const topology = source as unknown as Parameters<typeof feature>[0];
  return objects.flatMap((object) =>
    shapesOf(feature(topology, object as Parameters<typeof feature>[1])),
  );
}

/**
 * The shapes in a GeoJSON or TopoJSON source. Throws when any part of it is
 * invalid, so a map never leaves a shape out without saying so, when it holds
 * nothing to draw, and when it holds more than `MAX_POSITIONS` or `MAX_SHAPES`.
 */
export async function parseMap(code: string): Promise<MapShape[]> {
  const source = record(JSON.parse(code));
  const shapes = source.type === "Topology" ? await topologyShapes(source) : shapesOf(source);
  if (shapes.length === 0) throw new Error("nothing to draw");
  refuseOversized(
    shapes.reduce((sum, shape) => sum + size(shape), 0),
    shapes.length,
  );
  return shapes;
}
