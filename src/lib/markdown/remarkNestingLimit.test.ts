import { describe, expect, it } from "vitest";
import { buildProcessor, buildRemarkPlugins } from "./pipeline";
import { MAX_DEPTH } from "./rehypeDepthLimit";

const processor = buildProcessor(buildRemarkPlugins({}), []);
const parse = (markdown: string) => processor.parse(markdown);
const nested = (open: string, close: string, count: number) =>
  open.repeat(count) + close.repeat(count);

describe("remarkNestingLimit", () => {
  it.each([
    ["emphasis", "*a ", "b*"],
    ["strong emphasis", "**a ", "b**"],
    ["underscores", "_a ", "b_ "],
    ["strikethrough", "~~a ", "b~~ "],
    ["images", "![a ", "](u)"],
    ["links around images", "[![a ", "](u)](u)"],
    ["mixed spans", "*a ~~b __c ", "d__ e~~ f*"],
    ["one run of asterisks", "*", "*"],
  ])("refuses %s nested too deep while parsing", (_what, open, close) => {
    const center = open === "*" ? "a" : "";
    expect(() => parse(open.repeat(1000) + center + close.repeat(1000))).toThrow(
      /Nested more than 160 levels/,
    );
  });

  it("accepts spans up to the limit", () => {
    expect(() => parse(nested("*a ", "b*", MAX_DEPTH))).not.toThrow();
    expect(() => parse(nested("*a ", "b*", MAX_DEPTH + 1))).toThrow(/Nested more than 160 levels/);
  });

  it("does not count spans beside each other, unclosed ones, or code", () => {
    expect(() => parse("*a* **b** ~~c~~ [d](u) ![e](u) ".repeat(400))).not.toThrow();
    expect(() => parse("*a ".repeat(1000))).not.toThrow();
    expect(() => parse(`\`\`\`c\n${nested("*a ", "b* ", 1000)}\n\`\`\``)).not.toThrow();
  });
});
