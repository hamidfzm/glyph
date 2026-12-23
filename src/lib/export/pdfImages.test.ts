import { describe, expect, it, vi } from "vitest";
import type { CanvasBoardModel } from "@/lib/canvas/exportModel";
import { buildCanvasPdf } from "./canvasPdf";
import { buildPdf } from "./pdf";
import { loadPdfEngine } from "./pdfEngine";
import { dropRefusedImages } from "./pdfImages";

vi.mock("@/lib/export/pdfFonts", () => import("@/test/robotoVfs"));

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
    expect(isPdf(await buildPdf(`<p>Text</p><p><img src="${src}"></p>`, { title: "Doc" }))).toBe(
      true,
    );
  });

  it("is still built from a canvas with one on a card", async () => {
    const card = { kind: "card", x: 0, y: 0, width: 200, height: 100 } as const;
    const model: CanvasBoardModel = {
      width: 200,
      height: 100,
      cards: [
        {
          ...card,
          borderColor: "#000",
          background: "#fff",
          html: `<p><img src="${truncated}"></p>`,
        },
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
