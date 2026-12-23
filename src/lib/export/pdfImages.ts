import type { Content } from "pdfmake/interfaces";
import { convertHtmlToPdf } from "./htmlToPdf";
import type { loadPdfEngine } from "./pdfEngine";

type PdfEngine = Awaited<ReturnType<typeof loadPdfEngine>>;

/**
 * Leave its description in place of each image the engine refuses, such as a
 * truncated file. For the retry of a build that threw: only the engine knows
 * which image that was, and one must not sink the whole export.
 */
export async function dropRefusedImages(engine: PdfEngine, html: string): Promise<string> {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    const content: Content = convertHtmlToPdf(img.outerHTML);
    try {
      await engine.createPdf({ content }).getBuffer();
    } catch {
      img.replaceWith(img.alt);
    }
  }
  return doc.body.innerHTML;
}
