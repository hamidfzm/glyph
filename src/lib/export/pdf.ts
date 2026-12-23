import type { TDocumentDefinitions } from "pdfmake/interfaces";
import { embeddedFontsReady } from "./embeddedFonts";
import { convertHtmlToPdf } from "./htmlToPdf";
import { loadPdfEngine } from "./pdfEngine";
import { dropRefusedImages } from "./pdfImages";
import { rasterizeSvgsInHtml } from "./rasterize";
import { BODY_FONT_SIZE } from "./svgPdfNode";

export interface PdfMetadata {
  title: string;
  author?: string;
}

// Width of the off-screen host, wide enough that a diagram sized to its
// container is laid out at its natural width rather than squeezed.
const HOST_WIDTH = 900;

type PdfEngine = Awaited<ReturnType<typeof loadPdfEngine>>;

async function renderPdf(
  engine: PdfEngine,
  bodyHtml: string,
  meta: PdfMetadata,
): Promise<Uint8Array> {
  // The content is mounted off-screen for the whole render: pdfmake reads each
  // diagram's computed style through the browser, which only works while the
  // SVG is in the document (see `svgNode`). The engine draws SVGs during
  // getBuffer(), so the host cannot be removed before that resolves.
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${HOST_WIDTH}px`;
  host.innerHTML = bodyHtml;
  document.body.appendChild(host);

  const docDefinition: TDocumentDefinitions = {
    info: { title: meta.title, author: meta.author },
    content: convertHtmlToPdf(host),
    defaultStyle: { fontSize: BODY_FONT_SIZE, lineHeight: 1.3 },
    pageMargins: [40, 40, 40, 40],
  };

  try {
    // The walk named the fonts the SVGs embed; pdfmake reads its font list when
    // the build starts.
    await embeddedFontsReady();
    const buffer = await engine.createPdf(docDefinition).getBuffer();
    return new Uint8Array(buffer);
  } finally {
    host.remove();
  }
}

/**
 * Build a vector PDF from prepared body HTML — selectable text, embedded
 * PNG/JPEG images, real tables and lists, and diagrams/SVG images as true
 * vector `svg` nodes. Math is reduced to its LaTeX source or a raster image
 * (vector math is #256). Produced directly, with no print dialog.
 *
 * pdfmake's SVG renderer (svg-to-pdfkit) can't draw every SVG feature (some
 * filters, CSS, markers), so a failed vector build retries once with every
 * SVG rasterized to PNG and without the images the engine refuses, so neither
 * one exotic diagram nor one damaged picture sinks the whole export.
 */
export async function buildPdf(bodyHtml: string, meta: PdfMetadata): Promise<Uint8Array> {
  // Outside the retry: fonts that cannot be read are no SVG problem to rasterize away.
  const engine = await loadPdfEngine();
  try {
    return await renderPdf(engine, bodyHtml, meta);
  } catch {
    const html = await dropRefusedImages(engine, await rasterizeSvgsInHtml(bodyHtml));
    return renderPdf(engine, html, meta);
  }
}
