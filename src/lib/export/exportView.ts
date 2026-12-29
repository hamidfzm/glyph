import { invoke } from "@tauri-apps/api/core";
import { collectStyles } from "@/lib/export/collectStyles";
import { buildHtmlDocument } from "@/lib/export/html";
import type { ExportMeta } from "@/lib/export/meta";
import { buildViewBoard, buildViewPage } from "@/lib/export/viewExport";
import { type ExportFormat, epubMetadata, writeBinary } from "@/lib/export/writeExport";
import type { DocumentViewExports } from "@/lib/plugins/types";

/**
 * Export the document an editable view has drawn into `live`: its page as HTML,
 * EPUB or DOCX, its board as a vector PDF. Writes nothing when the view has
 * nothing to export.
 *
 * The heavy builders (jszip / docx / pdfmake) are imported here so they load
 * only when the user actually exports.
 */
export async function exportView(
  exports: DocumentViewExports,
  live: HTMLElement,
  format: ExportFormat,
  path: string,
  meta: ExportMeta,
): Promise<void> {
  if (format === "pdf") {
    const board = await buildViewBoard(exports, live);
    if (board === null) return;
    const { buildBoardPdf } = await import("@/lib/export/boardPdf");
    await writeBinary(path, await buildBoardPdf(board, { title: meta.title, author: meta.author }));
    return;
  }

  const body = await buildViewPage(exports, live, format);
  if (body === null) return;

  if (format === "html") {
    const html = buildHtmlDocument({
      bodyHtml: body,
      title: meta.title,
      css: collectStyles(),
      dark: document.documentElement.classList.contains("dark"),
      bodyClass: "glyph-view-page",
    });
    await invoke("write_file", { path, content: html });
    return;
  }

  if (format === "epub") {
    const { buildEpub } = await import("@/lib/export/epub");
    await writeBinary(
      path,
      await buildEpub({
        bodyHtml: body,
        css: collectStyles(),
        entries: [],
        bodyClass: "glyph-view-page",
        metadata: epubMetadata(meta.title, meta.author),
      }),
    );
    return;
  }

  const { buildDocx } = await import("@/lib/export/docx");
  await writeBinary(path, await buildDocx(body, { title: meta.title, author: meta.author }));
}
