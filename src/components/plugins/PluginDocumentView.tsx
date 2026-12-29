import { DocumentFrame, type DocumentFrameProps } from "@/components/markdown/DocumentFrame";
import { useDocumentViewMount } from "@/hooks/useDocumentViewMount";
import { DOCUMENT_VIEW_CLASS } from "@/lib/documentBody";
import type { DocumentViewEntry } from "@/lib/plugins/types";

interface PluginDocumentViewProps extends DocumentFrameProps {
  view: DocumentViewEntry;
  filePath: string;
  content: string;
  /** Called when `mount()` throws, so the host can show the source instead. */
  onError: (view: DocumentViewEntry) => void;
}

/**
 * A document drawn by a plugin's view, inside the app's own scroller and
 * search. The plugin draws inside the body element, so print and every
 * export read its markup as they do a markdown document's. Mount it per file:
 * the view is told of new text, not of another path.
 */
export function PluginDocumentView({
  view,
  filePath,
  content,
  onError,
  ...frame
}: PluginDocumentViewProps) {
  const bodyRef = useDocumentViewMount({ view, filePath, content, mode: "view", onError });

  return (
    <DocumentFrame contentRef={bodyRef} {...frame}>
      <div ref={bodyRef} className={`${DOCUMENT_VIEW_CLASS} px-8 pt-6`} />
    </DocumentFrame>
  );
}
