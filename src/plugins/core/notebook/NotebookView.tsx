import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { I18nApi, ViewedDocument } from "@/lib/plugins/types";
import { NotebookCells } from "./NotebookCells";
import { NotebookError } from "./NotebookError";
import { NotebookErrorBoundary } from "./NotebookErrorBoundary";
import { NotebookContext, type NotebookHost } from "./notebookContext";
import { parseNotebook } from "./parseNotebook";
import { NotebookParseError } from "./types";
import { useLanguageVersion } from "./useLanguageVersion";

interface NotebookViewProps extends Pick<NotebookHost, "t" | "mountMarkdown"> {
  doc: ViewedDocument;
  i18n: Pick<I18nApi, "onLanguageChange">;
  /** Called once the cells are in the document. */
  onDrawn: () => void;
}

/** A notebook's cells, following the file as it changes on disk. */
export function NotebookView({ doc, t, mountMarkdown, i18n, onDrawn }: NotebookViewProps) {
  const text = useSyncExternalStore(doc.onChange, doc.getText);
  useLanguageVersion(i18n);
  useEffect(() => onDrawn(), [onDrawn]);
  const host = useMemo(
    () => ({ t, mountMarkdown, filePath: doc.path }),
    [t, mountMarkdown, doc.path],
  );

  const parsed = useMemo(() => {
    try {
      return { notebook: parseNotebook(text), error: null };
    } catch (err) {
      return {
        notebook: null,
        // parseNotebook only throws NotebookParseError; the String(err) arm is a
        // defensive fallback for any unexpected throw.
        /* c8 ignore next */
        error: err instanceof NotebookParseError ? err.message : String(err),
      };
    }
  }, [text]);

  return (
    <NotebookContext.Provider value={host}>
      <div className="notebook-body">
        {parsed.notebook ? (
          <NotebookErrorBoundary text={text}>
            <NotebookCells notebook={parsed.notebook} />
          </NotebookErrorBoundary>
        ) : (
          <NotebookError detail={parsed.error} />
        )}
      </div>
    </NotebookContext.Provider>
  );
}
