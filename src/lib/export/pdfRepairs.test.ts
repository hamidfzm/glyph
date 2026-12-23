import { describe, expect, it, vi } from "vitest";
import type { CanvasBoardModel } from "@/lib/canvas/exportModel";
import { buildCanvasPdf } from "./canvasPdf";
import { buildPdf } from "./pdf";
import { loadPdfEngine } from "./pdfEngine";
import { buildWithRepairs, dropRefusedImages } from "./pdfRepairs";
import { rasterizeSvgsInHtml } from "./rasterize";

vi.mock("@/lib/export/pdfFonts", () => import("@/test/robotoVfs"));
// The real one draws on a canvas, which this environment lacks.
vi.mock("./rasterize", () => ({
  rasterizeSvgsInHtml: vi.fn(async (html: string) => html.replace(/<svg.*?<\/svg>/gs, "[diagram]")),
}));

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const good = `data:image/png;base64,${PNG}`;
// Its header is whole, so it has a size, but the file ends before its pixels.
const truncated = `data:image/png;base64,${PNG.slice(0, 44)}`;
const gifNamedPng = `data:image/png;base64,${btoa("GIF89a\x03\x00\x05\x00")}`;
const isPdf = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes.slice(0, 4)) === "%PDF";

describe("a PDF holding an image the engine refuses", () => {
  it.each([
    ["truncated", truncated],
    ["misnamed", gifNamedPng],
  ])("is still built from a document with a %s one", async (_kind, src) => {
    const bytes = await buildPdf(`<p>Text</p><p><img src="${src}"></p>`, { title: "Doc" });
    expect(isPdf(bytes)).toBe(true);
  });

  it.each([
    ["a damaged picture", `<p><img src="${truncated}"></p>`],
    [
      "an icon that is an SVG",
      '<svg width="9" height="9"><image width="9" height="9" href="data:image/svg+xml,%3Csvg/%3E"></image></svg>',
    ],
  ])("is still built from a canvas with %s on a card", async (_kind, html) => {
    const card = { kind: "card", x: 0, y: 0, width: 200, height: 100 } as const;
    const model: CanvasBoardModel = {
      width: 200,
      height: 100,
      cards: [
        { ...card, borderColor: "#000", background: "#fff", html },
        { ...card, borderColor: "#000", background: "#fff", fileName: "plan.md" },
      ],
      edgesSvg: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"></svg>',
    };
    expect(isPdf(await buildCanvasPdf(model, { title: "Board" }))).toBe(true);
  });

  it("loses that image alone, for its description", async () => {
    const html = `<p><img src="${good}" alt="kept"><img src="${truncated}" alt="A chart"></p>`;
    expect(await dropRefusedImages(await loadPdfEngine(), html)).toBe(
      `<p><img src="${good}" alt="kept">A chart</p>`,
    );
  });
});

describe("buildWithRepairs", () => {
  const html = `<svg><rect></rect></svg><img src="${truncated}" alt="A chart">`;

  // What each build was given, when the first `errors.length` of them throw.
  async function builds(...errors: string[]): Promise<string[]> {
    const given: string[] = [];
    await buildWithRepairs(await loadPdfEngine(), async (repair) => {
      given.push(await repair(html));
      if (given.length <= errors.length) throw new Error(errors[given.length - 1]);
      return new Uint8Array();
    });
    return given;
  }

  it("repairs what the error names, and the rest only when that was not enough", async () => {
    vi.mocked(rasterizeSvgsInHtml).mockClear();
    const image = "Invalid image: Error: Incomplete or corrupt PNG file";
    const imageGone = "<svg><rect></rect></svg>A chart";
    const svgGone = `[diagram]<img src="${truncated}" alt="A chart">`;

    expect(await builds()).toEqual([html]);
    expect(await builds(image)).toEqual([html, imageGone]);
    expect(rasterizeSvgsInHtml).not.toHaveBeenCalled();
    expect(await builds("svg")).toEqual([html, svgGone]);
    expect(await builds("svg", image)).toEqual([html, svgGone, "[diagram]A chart"]);
  });
});
