import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COLOR_PROPERTIES, rewriteColors } from "./rewriteColors";

// jsdom computes no color and has no canvas: both are stubbed, and the WebKit
// smoke test (pdfCapture.spec.ts) runs the real ones.
describe("rewriteColors", () => {
  const computed = new Map<Element, Record<string, string>>();
  const pixels: Record<string, number[]> = {
    "color(srgb 0.184314 0.309804 0.878431 / 0.6)": [47, 79, 224, 153],
    "oklch(0.6 0.2 30)": [222, 73, 51, 255],
  };
  let fill = "";
  const ctx = {
    get fillStyle() {
      return fill;
    },
    // Like a canvas, it keeps its fill at a color it cannot read.
    set fillStyle(color: string) {
      if (color in pixels || color.startsWith("#")) fill = color;
    },
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    getImageData: () => ({ data: pixels[fill] }),
  };
  let getContext: ReturnType<typeof vi.spyOn>;
  let block: HTMLElement;

  beforeEach(() => {
    getContext = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    vi.spyOn(window, "getComputedStyle").mockImplementation(
      (node) =>
        ({
          getPropertyValue: (property: string) => computed.get(node)?.[property] ?? "",
        }) as CSSStyleDeclaration,
    );
    block = document.createElement("p");
    block.innerHTML = "<a>one</a> <a>two</a>";
    document.body.append(block);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    computed.clear();
    block.remove();
    document.body.removeAttribute("style");
  });

  it("rewrites a color the capture cannot parse as the one the browser paints", () => {
    const [one, two] = Array.from(block.querySelectorAll("a"));
    const mixed = "color(srgb 0.184314 0.309804 0.878431 / 0.6)";
    computed.set(one, { "border-bottom-color": mixed });
    computed.set(two, { "border-bottom-color": mixed });
    computed.set(block, { color: "oklch(0.6 0.2 30)" });
    computed.set(document.body, { "background-color": "oklch(0.6 0.2 30)" });

    rewriteColors(document, block);

    for (const link of [one, two]) {
      expect(link.style.getPropertyValue("border-bottom-color")).toBe("rgba(47, 79, 224, 0.6)");
      // Over any rule of the stylesheet's.
      expect(link.style.getPropertyPriority("border-bottom-color")).toBe("important");
    }
    expect(block.style.color).toBe("rgba(222, 73, 51, 1)");
    // The page's own background is parsed with the block.
    expect(document.body.style.backgroundColor).toBe("rgba(222, 73, 51, 1)");
  });

  it("keeps the rest of a value that holds a color, an image's address too", () => {
    const write = vi.spyOn(CSSStyleDeclaration.prototype, "setProperty");
    // The address reads as a color, and is the document's to write.
    const address = 'url("https://example.test/a\\"b/color(1).png")';
    computed.set(block, {
      "box-shadow": "oklch(0.6 0.2 30) 0px 2px 8px 0px",
      "background-image": `${address}, linear-gradient(oklch(0.6 0.2 30), rgb(255, 0, 0))`,
    });
    rewriteColors(document, block);
    expect(write).toHaveBeenCalledWith(
      "box-shadow",
      "rgba(222, 73, 51, 1) 0px 2px 8px 0px",
      "important",
    );
    expect(write).toHaveBeenCalledWith(
      "background-image",
      `${address}, linear-gradient(rgba(222, 73, 51, 1), rgb(255, 0, 0))`,
      "important",
    );
  });

  it("leaves a color the capture can parse as it is, and asks for no canvas", () => {
    computed.set(block, {
      color: "rgb(1, 2, 3)",
      "background-color": "rgba(0, 0, 0, 0)",
      "background-image": 'url("https://example.test/color(1).png")',
    });
    rewriteColors(document, block);
    expect(block.getAttribute("style")).toBeNull();
    expect(getContext).not.toHaveBeenCalled();
  });

  // The capture then fails and the block exports as text, never in another color.
  it("leaves a color the canvas cannot read as it is", () => {
    computed.set(block, { color: "oklch(0.6 0.2 30)", "background-color": "lab(unreadable)" });
    rewriteColors(document, block);
    expect(block.style.color).toBe("rgba(222, 73, 51, 1)");
    expect(block.style.backgroundColor).toBe("");
  });

  // A property left out loses the whole capture at the first such color in it.
  it("names every property html2canvas reads a color from", () => {
    const source = readFileSync(
      path.join(process.cwd(), "node_modules/html2canvas/dist/html2canvas.js"),
      "utf8",
    );
    const descriptor = /\n {4}var \w+ = \{\n {8}name: ['"]([\w-]+)['"],[\s\S]*?\n {4}\};/g;
    const readsColor = /format: 'color'|color\$1\.parse|image\.parse/;
    const names = Array.from(source.matchAll(descriptor))
      .filter(([body]) => readsColor.test(body))
      .map(([, name]) => name);
    // The four border colors are built by a function, which this does not see.
    expect(names).toContain("list-style-image");
    expect(names).toHaveLength(8);
    expect(COLOR_PROPERTIES).toEqual(expect.arrayContaining(names));
  });
});
