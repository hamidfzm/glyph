import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_MEASURE, rasterizeElement, rasterizeSvgsInHtml, svgToPng } from "./rasterize";

const html2canvas = vi.fn();
vi.mock("html2canvas", () => ({
  default: (...args: unknown[]) => html2canvas(...args),
}));

// patches/html2canvas@1.4.1.patch puts a list's marker on the side its item
// starts. A bundler picks a build by its own rules: Vite the module, esbuild
// the browser one.
describe("the html2canvas patch", () => {
  it("is in every build a bundler can pick", () => {
    const root = path.join(process.cwd(), "node_modules/html2canvas");
    const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    const builds = [...new Set([manifest.main, manifest.module, manifest.browser])];
    expect(builds).toHaveLength(2);
    for (const build of builds) {
      expect(readFileSync(path.join(root, build), "utf8")).toContain("Patched: a marker sits");
    }
  });
});

describe("rasterizeElement", () => {
  type Options = {
    ignoreElements: (node: Element) => boolean;
    onclone: (doc: Document, clone: HTMLElement) => void;
  };
  const lastOptions = () => (html2canvas.mock.lastCall as [HTMLElement, Options])[1];

  it("captures at 2x on white and reports the on-screen width in points", async () => {
    html2canvas.mockResolvedValue({
      width: 400,
      height: 50,
      toDataURL: () => "data:image/png;base64,ELEMENT",
    });
    const el = document.createElement("div");
    await expect(rasterizeElement(el, "fit-content")).resolves.toEqual({
      src: "data:image/png;base64,ELEMENT",
      width: 150,
    });
    expect(html2canvas).toHaveBeenCalledWith(
      el,
      expect.objectContaining({ backgroundColor: "#ffffff", scale: 2, logging: false }),
    );
  });

  it("rejects a capture with no box, so the caller keeps the block", async () => {
    // A block inside a collapsed <details> has no layout box.
    html2canvas.mockResolvedValue({ width: 0, height: 0, toDataURL: () => "data:," });
    await expect(rasterizeElement(document.createElement("p"), PAGE_MEASURE)).rejects.toThrow();
  });

  it("crops a margin around the clone's box, so spilled ink is kept", async () => {
    html2canvas.mockResolvedValue({ width: 2, height: 2, toDataURL: () => "" });
    await rasterizeElement(document.createElement("p"), PAGE_MEASURE);
    const options = lastOptions();
    const clone = document.createElement("p");
    clone.getBoundingClientRect = () => ({ width: 100.4, height: 20 }) as DOMRect;
    options.onclone(document, clone);
    expect(options).toMatchObject({ x: -8, y: -8, width: 117, height: 36 });
  });

  it("clones only the head, the plugins' styles and the element's own line", async () => {
    html2canvas.mockResolvedValue({ width: 2, height: 2, toDataURL: () => "" });
    const section = document.createElement("section");
    section.innerHTML =
      "<p><b>in</b></p><style data-plugin-style></style><style></style><p>sibling</p>";
    document.body.append(section);
    try {
      const target = section.firstElementChild as HTMLElement;
      await rasterizeElement(target, PAGE_MEASURE);
      const { ignoreElements } = lastOptions();
      expect(ignoreElements(document.head)).toBe(false);
      expect(ignoreElements(section)).toBe(false);
      expect(ignoreElements(target.firstElementChild as Element)).toBe(false);
      const [plugin, colorScheme] = section.querySelectorAll("style");
      expect(ignoreElements(plugin)).toBe(false);
      expect(ignoreElements(colorScheme)).toBe(true);
      expect(ignoreElements(section.lastElementChild as Element)).toBe(true);
    } finally {
      section.remove();
    }
  });

  it("leaves out what only works in the app, and pairs the SVGs that remain", async () => {
    html2canvas.mockResolvedValue({ width: 2, height: 2, toDataURL: () => "" });
    const live = document.createElement("ul");
    live.innerHTML =
      '<li><div data-fenced-language="geojson"><div data-export-ignore="">' +
      '<svg style="stroke: red"><path></path></svg></div>' +
      '<svg style="stroke: rgb(9, 9, 9)"></svg></div></li>';
    document.body.append(live);
    const clone = document.createElement("ul");
    clone.innerHTML = '<li><svg style="stroke: rgb(238, 238, 238)"></svg></li>';
    document.body.append(clone);
    try {
      await rasterizeElement(live, PAGE_MEASURE);
      const { ignoreElements, onclone } = lastOptions();
      expect(ignoreElements(live.querySelector("[data-export-ignore]") as Element)).toBe(true);
      expect(ignoreElements(live.querySelector("[data-fenced-language] > svg") as Element)).toBe(
        false,
      );

      onclone(document, clone);
      expect(clone.querySelector("svg")?.style.stroke).toBe("rgb(9, 9, 9)");
    } finally {
      live.remove();
      clone.remove();
      document.documentElement.style.removeProperty("--glyph-font-size");
    }
  });

  it("lays out the clone light, at the page's size, keeping authored SVG paint", async () => {
    html2canvas.mockResolvedValue({ width: 2, height: 2, toDataURL: () => "" });
    const live = document.createElement("p");
    live.innerHTML = '<svg></svg><svg style="stroke: rgb(9, 9, 9)"></svg>';
    await rasterizeElement(live, "fit-content");
    // Stand-in for html2canvas's cloned document: dark, with the live dark
    // paint inlined on every SVG node.
    document.documentElement.classList.add("dark");
    const theme = document.createElement("style");
    theme.textContent = "svg { fill: rgb(1, 2, 3); } .dark svg { fill: rgb(238, 238, 238); }";
    document.head.append(theme);
    const clone = document.createElement("p");
    const darkPaint = "fill: rgb(238, 238, 238); stroke: rgb(238, 238, 238)";
    clone.innerHTML = `<svg style="${darkPaint}"></svg><svg style="${darkPaint}"></svg>`;
    document.body.append(clone);
    const root = document.documentElement;
    root.style.setProperty("--glyph-image-max-width", "50%");
    root.style.setProperty("--glyph-image-max-height", "80vh");
    try {
      lastOptions().onclone(document, clone);
      expect(root.classList.contains("dark")).toBe(false);
      expect(root.style.getPropertyValue("--glyph-image-max-width")).toBe("");
      expect(root.style.getPropertyValue("--glyph-image-max-height")).toBe("");
      expect(root.style.getPropertyValue("--glyph-font-size")).toMatch(/^14\.66+\d*px$/);
      expect(clone.style.width).toBe("fit-content");
      expect(clone.style.minWidth).toBe(PAGE_MEASURE);
      const [plain, authored] = Array.from(clone.querySelectorAll("svg"));
      expect(plain.style.fill).toBe("rgb(1, 2, 3)");
      expect(plain.style.stroke).not.toBe("rgb(238, 238, 238)");
      expect(authored.style.fill).toBe("rgb(1, 2, 3)");
      expect(authored.style.stroke).toBe("rgb(9, 9, 9)");
    } finally {
      theme.remove();
      clone.remove();
      document.documentElement.classList.remove("dark");
      document.documentElement.style.removeProperty("--glyph-font-size");
    }
  });
});

describe("rasterizeSvgsInHtml", () => {
  // `toPng` is injected: the real svgToPng needs a browser canvas.
  const toPng = vi.fn(async (_svg: string) => "data:image/png;base64,RASTER");

  beforeEach(() => {
    toPng.mockClear();
  });

  it("replaces <svg> elements with PNG <img> tags", async () => {
    const html = '<p>before</p><svg width="10"><rect/></svg><p>after</p>';
    const out = await rasterizeSvgsInHtml(html, toPng);
    expect(out).not.toContain("<svg");
    expect(out).toContain('src="data:image/png;base64,RASTER"');
    expect(out).toContain("before");
    expect(out).toContain("after");
    // The markup handed to the rasterizer regains its xmlns (required for
    // decoding via a standalone <img>).
    expect(toPng.mock.calls[0][0]).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it("shows a bitmap at the size its SVG had", async () => {
    const canvas = `data:image/png;base64,${btoa("\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\xb4\0\0\0\x50")}`;
    toPng.mockResolvedValueOnce(canvas).mockResolvedValueOnce(canvas);
    const picture = `<img src="data:image/svg+xml,${encodeURIComponent("<svg/>")}">`;
    const out = await rasterizeSvgsInHtml(`<svg width="90"></svg>${picture}`, toPng);
    expect(out.match(/data-capture-width="90"/g)).toHaveLength(2);
  });

  it("rewrites data:image/svg+xml image sources to PNG", async () => {
    const uri = `data:image/svg+xml,${encodeURIComponent("<svg><rect/></svg>")}`;
    const out = await rasterizeSvgsInHtml(`<img src="${uri}">`, toPng);
    expect(out).toContain('src="data:image/png;base64,RASTER"');
    expect(out).not.toContain("svg+xml");
  });

  it("leaves raster images untouched", async () => {
    const html = '<img src="data:image/png;base64,KEEP">';
    expect(await rasterizeSvgsInHtml(html, toPng)).toContain("KEEP");
    expect(toPng).not.toHaveBeenCalled();
  });

  it("drops an element whose rasterization fails instead of aborting", async () => {
    toPng.mockRejectedValueOnce(new Error("no canvas"));
    const out = await rasterizeSvgsInHtml("<svg><rect/></svg><p>kept</p>", toPng);
    expect(out).not.toContain("<svg");
    expect(out).not.toContain("<img");
    expect(out).toContain("kept");
  });

  it("drops a data: SVG image whose rasterization fails", async () => {
    toPng.mockRejectedValueOnce(new Error("no canvas"));
    const uri = `data:image/svg+xml,${encodeURIComponent("<svg><rect/></svg>")}`;
    const out = await rasterizeSvgsInHtml(`<img src="${uri}"><p>kept</p>`, toPng);
    expect(out).not.toContain("<img");
    expect(out).toContain("kept");
  });
});

describe("svgToPng", () => {
  // jsdom has no image decoding and no canvas: each seam is stubbed so the
  // promise wiring (dimensions, fallbacks) is testable.
  const image = { naturalWidth: 100, naturalHeight: 50, fail: false };
  const ctx = { scale: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: "" };
  let getContext: ReturnType<typeof vi.spyOn>;
  let toDataURL: ReturnType<typeof vi.spyOn>;
  let lastSrc = "";

  class FakeImage {
    naturalWidth = image.naturalWidth;
    naturalHeight = image.naturalHeight;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      lastSrc = value;
      queueMicrotask(() => (image.fail ? this.onerror?.() : this.onload?.()));
    }
  }

  beforeEach(() => {
    image.naturalWidth = 100;
    image.naturalHeight = 50;
    image.fail = false;
    ctx.drawImage.mockClear();
    vi.stubGlobal("Image", FakeImage);
    getContext = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    toDataURL = vi
      .spyOn(HTMLCanvasElement.prototype, "toDataURL")
      .mockReturnValue("data:image/png;base64,PNG");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("draws the image, from a URL that leaves the canvas readable, on a white 2x canvas", async () => {
    await expect(svgToPng("<svg/>")).resolves.toBe("data:image/png;base64,PNG");
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.any(FakeImage), 0, 0, 100, 50);
    expect(lastSrc).toBe(`data:image/svg+xml,${encodeURIComponent("<svg/>")}`);
  });

  it("falls back to 800x600 when the image reports no size", async () => {
    image.naturalWidth = 0;
    image.naturalHeight = 0;
    await svgToPng("<svg/>");
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.any(FakeImage), 0, 0, 800, 600);
  });

  it("rejects when the canvas has no 2d context", async () => {
    getContext.mockReturnValue(null);
    await expect(svgToPng("<svg/>")).rejects.toThrow("no 2d context");
  });

  it("rejects, and does not hang, when the canvas cannot be read", async () => {
    toDataURL.mockImplementation(() => {
      throw new Error("tainted");
    });
    await expect(svgToPng("<svg/>")).rejects.toThrow("tainted");
  });

  it("rejects when the SVG fails to decode", async () => {
    image.fail = true;
    await expect(svgToPng("<svg/>")).rejects.toThrow("svg load failed");
  });
});
