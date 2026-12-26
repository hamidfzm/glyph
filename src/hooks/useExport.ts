import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { isCanvasFile } from "@/lib/canvasExtensions";
import { documentBody } from "@/lib/documentBody";
import { errorMessage } from "@/lib/errorMessage";
import type { ExportFormat } from "@/lib/export/writeExport";
import { pickSave } from "@/lib/pickers";
import {
  blurEditableView,
  documentViewFor,
  editableViewElement,
} from "@/lib/plugins/documentViews";
import { epubMediaLimitBytes, type PrintSettings } from "@/lib/settings";
import type { ExportNoticeActions } from "./useExportNotice";
import type { TocEntry } from "./useTableOfContents";

export type { ExportFormat };

interface UseExportOptions extends ExportNoticeActions {
  readEntries: () => TocEntry[];
  settings: PrintSettings;
  filePath: string | undefined;
  content: string | null;
}

export interface ExportHandlers {
  exportHtml: () => Promise<void>;
  exportDocx: () => Promise<void>;
  exportEpub: () => Promise<void>;
  exportPdf: () => Promise<void>;
  // The format currently being written, or null when idle. Drives the progress
  // indicator; a document with many embedded images can take a noticeable
  // moment to assemble.
  exporting: ExportFormat | null;
}

/**
 * Export the active document to HTML/DOCX/EPUB/PDF. Reuses the rendered DOM
 * for fidelity, shows a native save dialog, and writes a file via Rust commands
 * (text for HTML, bytes for DOCX/EPUB/PDF), with no print dialog. The separate
 * File > Print item is the print-dialog path. An export that fails says so in
 * the export notice; a cancelled dialog says nothing.
 */
export function useExport({
  readEntries,
  settings,
  filePath,
  content,
  showNotice,
  captureSeenNotice,
}: UseExportOptions): ExportHandlers {
  const { t } = useTranslation("common");
  const includeToc = settings.includeToc;
  const epubMediaLimit = epubMediaLimitBytes(settings.epubMediaLimit);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

  const run = useCallback(
    async (format: ExportFormat) => {
      // Judged from the file, not the DOM: a note's raw HTML can carry the
      // board's class names and would otherwise route its export to the board
      // builder, which then finds no board and writes nothing.
      const canvas = filePath !== undefined && isCanvasFile(filePath);
      const view = filePath === undefined ? undefined : documentViewFor(filePath);
      // None when the view failed to mount: its source is on screen instead.
      const viewElement = view?.exports ? editableViewElement() : null;
      // Cheap guard so we don't pop a save dialog with nothing to export.
      if (!canvas && !viewElement && !documentBody()) return;
      // What is being typed in the view is part of the document. As in a save,
      // the typing goes on.
      blurEditableView()?.focus();

      const dropSeenNotice = captureSeenNotice();
      try {
        // The export pipeline is loaded on first use so none of it (nor its
        // docx/epub/pdf dependencies) weighs down startup; a failed chunk load
        // lands in the same catch as a failed export.
        const [
          { exportView },
          { exportDocument },
          { deriveExportMeta },
          { EXPORT_EXT },
          { exportableRoot, waitForRenderIdle },
        ] = await Promise.all([
          import("@/lib/export/exportView"),
          import("@/lib/export/exportDocument"),
          import("@/lib/export/meta"),
          import("@/lib/export/writeExport"),
          import("@/lib/export/renderReady"),
        ]);

        const meta = deriveExportMeta(filePath, content);
        const ext = EXPORT_EXT[format];
        const path = await pickSave(`${meta.baseName}.${ext}`, t(`exportFilter.${format}`), [ext]);
        if (!path) return; // user cancelled

        // Show the indicator only for the real work, after the (blocking)
        // native dialog: image inlining and the build/write.
        setExporting(format);
        // The document can be closed while the native dialog sits open. There
        // is nothing to wait for then, and waiting would stall until the
        // gate's deadline instead of aborting.
        if (viewElement ? !viewElement.isConnected : !exportableRoot()) return;
        dropSeenNotice();
        // Export reads the live DOM, so a diagram still compiling or a lazy
        // plugin chunk still in flight would be snapshotted half-rendered.
        // Same gate the CLI export uses; normally settles in one quiet window.
        await waitForRenderIdle();
        if (canvas) {
          const { canvasExports } = await import("@/lib/canvas/exports");
          const board = exportableRoot();
          if (board) await exportView(canvasExports, board, format, path, meta);
        } else if (viewElement && view?.exports) {
          // The tab can close during the wait, and what is left measures as empty.
          if (viewElement.isConnected) {
            await exportView(view.exports, viewElement, format, path, meta);
          }
        } else {
          const entries = readEntries();
          await exportDocument(format, path, meta, { entries, includeToc, epubMediaLimit });
        }
      } catch (err) {
        console.error(`Failed to export ${format}:`, err);
        showNotice({ kind: "failed", reason: errorMessage(err) });
      } finally {
        setExporting(null);
      }
    },
    [readEntries, includeToc, epubMediaLimit, filePath, content, t, showNotice, captureSeenNotice],
  );

  // Handler identities depend only on `run`, so they stay stable while
  // `exporting` toggles — the menu-event subscription isn't torn down mid-export.
  const handlers = useMemo(
    () => ({
      exportHtml: () => run("html"),
      exportDocx: () => run("docx"),
      exportEpub: () => run("epub"),
      exportPdf: () => run("pdf"),
    }),
    [run],
  );

  return { ...handlers, exporting };
}
