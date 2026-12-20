import { describe, expect, it } from "vitest";
import { HIGHLIGHT_OPTIONS, hasCodeBlock, loadHighlight } from "./lazyHighlight";

describe("hasCodeBlock", () => {
  it("returns true for triple-backtick fences", () => {
    expect(hasCodeBlock("intro\n```js\ncode\n```\n")).toBe(true);
  });

  it("returns true for tilde fences", () => {
    expect(hasCodeBlock("intro\n~~~js\ncode\n~~~\n")).toBe(true);
  });

  it("returns false when there is no fence at the start of a line", () => {
    expect(hasCodeBlock("just text with ``` inline pseudo code")).toBe(false);
  });

  it("returns false for empty input", () => {
    expect(hasCodeBlock("")).toBe(false);
  });
});

describe("HIGHLIGHT_OPTIONS", () => {
  // The class highlight.js styles a block as code by, set or not on a fence.
  async function styledAsCode(language: string): Promise<boolean> {
    const code = {
      type: "element",
      tagName: "code",
      properties: { className: [`language-${language}`] as string[] },
      children: [{ type: "text", value: "{}" }],
    };
    const pre = { type: "element", tagName: "pre", properties: {}, children: [code] };
    const highlight = (await loadHighlight()) as unknown as (
      options: typeof HIGHLIGHT_OPTIONS,
    ) => (tree: unknown, file: { message(): void }) => void;
    highlight(HIGHLIGHT_OPTIONS)({ type: "root", children: [pre] }, { message() {} });
    return code.properties.className.includes("hljs");
  }

  it.each(["geojson", "topojson", "mermaid", "csv"])(
    "leaves a %s block alone, so its source is not styled as code",
    async (language) => {
      expect(await styledAsCode(language)).toBe(false);
    },
  );

  it("styles a block of a language it was not told to leave alone", async () => {
    expect(await styledAsCode("json")).toBe(true);
    expect(await styledAsCode("no-such-language")).toBe(true);
  });
});

describe("loadHighlight", () => {
  it("caches the returned plugin between calls", async () => {
    const a = await loadHighlight();
    const b = await loadHighlight();
    expect(a).toBe(b);
    expect(typeof a).toBe("function");
  });
});
