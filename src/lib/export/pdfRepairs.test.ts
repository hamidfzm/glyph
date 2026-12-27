import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportedBoard } from "@/lib/plugins/types";
import { buildBoardPdf } from "./boardPdf";
import { buildPdf } from "./pdf";
import { buildWithRepairs } from "./pdfRepairs";
import { rasterizeSvgsInHtml } from "./rasterize";

vi.mock("@/lib/export/pdfFonts", () => import("@/test/robotoVfs"));
// The real one draws on a canvas, which this environment lacks.
vi.mock("./rasterize", () => ({
  rasterizeSvgsInHtml: vi.fn(async (html: string) =>
    html.replace(/<svg.*?<\/svg>/gs, `<img src="${good}">`).replace(/data:image\/svg[^"]*/g, good),
  ),
}));

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const good = `data:image/png;base64,${PNG}`;
// Its header is whole, so it has a size, but the file ends before its pixels.
const truncated = `data:image/png;base64,${PNG.slice(0, 44)}`;
// Whole but for one byte of its packed pixels, which only fails while they are unpacked.
const damagedPixels = `data:image/png;base64,${PNG.replace("mNk+M9Q", "mNk+M9A")}`;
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
  ])("is still built from a board with %s on a card", async (_kind, html) => {
    const card = { kind: "card", x: 0, y: 0, width: 200, height: 100 } as const;
    const content = document.createElement("div");
    content.innerHTML = html;
    const board: ExportedBoard = {
      width: 200,
      height: 100,
      boxes: [
        { ...card, borderColor: "#000", background: "#fff", content },
        { ...card, borderColor: "#000", background: "#fff" },
      ],
      edges: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"></svg>',
    };
    expect(isPdf(await buildBoardPdf(board, { title: "Board" }))).toBe(true);
  });
});

describe("buildWithRepairs", () => {
  const sound = '<svg width="9" height="9"><rect width="9" height="9"></rect></svg>';
  const refused = '<svg width="9" height="9"><image width="9" height="9"></image></svg>';
  const picture = (markup: string) => `data:image/svg+xml,${encodeURIComponent(markup)}`;
  const bitmap = `<img src="${good}">`;

  // Each HTML the real engine was asked to build from `html`, the last with success.
  // `reword` replaces its error.
  async function builds(html: string, reword?: string): Promise<string[]> {
    const { convertHtmlToPdf } = await import("./htmlToPdf");
    const { loadPdfEngine } = await import("./pdfEngine");
    const engine = await loadPdfEngine();
    const draw = async (fragment: string) => {
      const content = convertHtmlToPdf(fragment);
      return new Uint8Array(await engine.createPdf({ content }).getBuffer());
    };
    const given: string[] = [];
    await buildWithRepairs(draw, async (repair) => {
      const repaired = await repair(html);
      given.push(repaired);
      return draw(repaired).catch((error) => {
        throw reword ? new Error(reword) : error;
      });
    });
    return given;
  }

  beforeEach(() => {
    vi.mocked(rasterizeSvgsInHtml).mockClear();
  });

  it("changes nothing the engine draws", async () => {
    const html = `${sound}<img src="${good}">`;
    expect(await builds(html)).toEqual([html]);
  });

  it.each([
    ["a damaged picture", `<img src="${truncated}" alt="A chart">`, "A chart"],
    ["a diagram", refused, bitmap],
    [
      "an SVG picture",
      `<img src="${picture(refused)}" alt="A chart">`,
      `<img src="${good}" alt="A chart">`,
    ],
  ])("replaces %s it refuses, and nothing beside it", async (_kind, html, repaired) => {
    const beside = `${sound}<img src="${picture(sound)}" alt="kept"><img src="${good}" alt="kept">`;
    expect(await builds(beside + html)).toEqual([beside + html, beside + repaired]);
  });

  it("tries no picture but the SVGs when the error names no image", async () => {
    const rest = `${sound}<img src="${good}">`;
    const html = `${rest}${refused}<img src="${picture(refused)}">`;
    expect(await builds(html, "unsupported svg")).toEqual([html, rest + bitmap + bitmap]);
  });

  it("tries a diagram as a whole, not the SVGs inside it", async () => {
    const html = `<svg width="20" height="20">${refused}</svg>`;
    expect(await builds(html)).toEqual([html, expect.stringContaining(bitmap)]);
    expect(rasterizeSvgsInHtml).toHaveBeenCalledTimes(1);
  });

  it("replaces a picture with damaged pixels, and nothing beside it", async () => {
    const html = `${sound}<img src="${damagedPixels}" alt="A chart"><img src="${good}">`;
    expect(await builds(html)).toEqual([html, html, `${sound}A chart<img src="${good}">`]);
  });

  it("makes every SVG a bitmap when nothing is refused alone", async () => {
    const html = `<p>Text</p>${sound}`;
    const given: string[] = [];
    await buildWithRepairs(
      async () => {},
      async (repair) => {
        given.push(await repair(html));
        if (given.at(-1)?.includes("<svg")) throw new Error("unknown");
        return new Uint8Array();
      },
    );
    expect(given).toEqual([html, html, html, `<p>Text</p>${bitmap}`]);
  });

  it("leaves nothing of a diagram that cannot be made a bitmap either", async () => {
    vi.mocked(rasterizeSvgsInHtml).mockResolvedValueOnce("");
    expect(await builds(`<p>Text</p>${refused}`)).toEqual([`<p>Text</p>${refused}`, "<p>Text</p>"]);
  });
});
