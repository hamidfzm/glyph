import type { Content } from "pdfmake/interfaces";
import { convertHtmlToPdf } from "./htmlToPdf";
import type { loadPdfEngine } from "./pdfEngine";
import { rasterizeSvgsInHtml } from "./rasterize";

export type PdfEngine = Awaited<ReturnType<typeof loadPdfEngine>>;
type Repair = (html: string) => Promise<string>;

/**
 * Leave its description in place of each image the engine refuses, such as a
 * truncated file. Its error does not say which image that was.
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

/**
 * Run `build`, and again on repaired HTML when the engine throws, so neither
 * one exotic diagram nor one damaged picture sinks the whole export. A repair
 * has a price (diagrams lose their vectors, every picture gets a trial build),
 * so the error picks the first one, and both run only if that was not enough.
 */
export async function buildWithRepairs(
  engine: PdfEngine,
  build: (repair: Repair) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const dropImages: Repair = (html) => dropRefusedImages(engine, html);
  const rasterizeSvgs: Repair = (html) => rasterizeSvgsInHtml(html);
  try {
    return await build(async (html) => html);
  } catch (error) {
    const isImageError = String(error).includes("Invalid image");
    try {
      return await build(isImageError ? dropImages : rasterizeSvgs);
    } catch {
      return build(async (html) => dropImages(await rasterizeSvgs(html)));
    }
  }
}
