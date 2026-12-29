import { Document, Packer } from "docx";
import { convertHtmlToDocx } from "./htmlToDocx";

export interface DocxMetadata {
  title: string;
  author?: string;
}

/**
 * Build a `.docx` from prepared body HTML. Headings, lists, tables, quotes,
 * code, links, and inline formatting are preserved. Marked math is reduced to
 * its TeX source and diagrams (SVG) are dropped — DOCX has no faithful equivalent.
 */
export async function buildDocx(bodyHtml: string, meta: DocxMetadata): Promise<Uint8Array> {
  const doc = new Document({
    title: meta.title,
    creator: meta.author || "Glyph",
    sections: [{ children: convertHtmlToDocx(bodyHtml) }],
  });
  const blob = await Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}
