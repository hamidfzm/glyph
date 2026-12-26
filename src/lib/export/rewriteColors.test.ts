import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rewriteColors } from "./rewriteColors";

// jsdom computes no color and has no canvas: both are stubbed, and the WebKit
// smoke test (pdfCapture.spec.ts) runs the real ones.
describe("rewriteColors", () => {
  const computed = new Map<Element, Record<string, string>>();
  const pixels: Record<string, number[]> = {
    "color(srgb 0.184314 0.309804 0.878431 / 0.6)": [47, 79, 224, 153],
    "oklch(0.6 0.2 30)": [222, 73, 51, 255],
  };
  const ctx = {
    fillStyle: "",
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    getImageData: () => ({ data: pixels[ctx.fillStyle] }),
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
    ctx.fillRect.mockClear();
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
    // Each color is painted once, however many nodes share it.
    expect(ctx.fillRect).toHaveBeenCalledTimes(2);
  });

  it("keeps the rest of a value that holds a color", () => {
    computed.set(block, { "box-shadow": "oklch(0.6 0.2 30) 0px 2px 8px 0px" });
    rewriteColors(document, block);
    expect(block.style.boxShadow).toBe("rgba(222, 73, 51, 1) 0px 2px 8px 0px");
  });

  it("leaves a color the capture can parse as it is, and asks for no canvas", () => {
    computed.set(block, {
      color: "rgb(1, 2, 3)",
      "background-color": "rgba(0, 0, 0, 0)",
      // Not a color: part of an address the document wrote.
      "background-image": 'url("https://example.test/color(1).png")',
    });
    rewriteColors(document, block);
    expect(block.getAttribute("style")).toBeNull();
    expect(getContext).not.toHaveBeenCalled();
  });
});
