import { describe, expect, it } from "vitest";
import { EMBED_DEPTH, MAX_DEPTH, rehypeDepthLimit } from "./rehypeDepthLimit";

interface Node {
  type: string;
  children: Node[];
}

/** A root whose deepest node sits `depth` levels below it. */
function nested(depth: number): Node {
  let node: Node = { type: "element", children: [] };
  for (let i = 1; i < depth; i++) node = { type: "element", children: [node] };
  return { type: "root", children: [{ type: "element", children: [] }, node] };
}

describe("rehypeDepthLimit", () => {
  const check = rehypeDepthLimit();

  it("accepts a tree as deep as the limit, and an empty one", () => {
    expect(() => check(nested(MAX_DEPTH))).not.toThrow();
    expect(() => check({ type: "root", children: [] })).not.toThrow();
  });

  it("refuses one level more", () => {
    expect(() => check(nested(MAX_DEPTH + 1))).toThrow(/Nested more than 512 levels/);
  });

  it("counts from the depth the tree is mounted at", () => {
    const embedded = rehypeDepthLimit({ start: 500 });
    expect(() => embedded(nested(12))).not.toThrow();
    expect(() => embedded(nested(13))).toThrow(/Nested more than 512 levels/);
  });

  it("tells an embed placeholder where its note starts, over what the document says", () => {
    const embed = { type: "element", properties: { dataEmbedTarget: "Note", dataEmbedDepth: "0" } };
    const plain = { type: "element", properties: {} };
    rehypeDepthLimit({ start: 100 })({
      type: "root",
      children: [plain, { type: "element", children: [embed] }],
    });
    expect(embed.properties.dataEmbedDepth).toBe(102 + EMBED_DEPTH);
    expect(plain.properties).toEqual({});
  });

  it("refuses a tree that would overflow a recursive walk with the same error", () => {
    expect(() => check(nested(200_000))).toThrow(/Nested more than 512 levels/);
  });
});
