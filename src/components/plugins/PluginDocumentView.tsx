import { useEffect, useRef, useState } from "react";
import { DocumentFrame, type DocumentFrameProps } from "@/components/markdown/DocumentFrame";
import { DOCUMENT_VIEW_CLASS } from "@/lib/documentBody";
import { contributionKey } from "@/lib/plugins/contributionKey";
import { DisposerBag } from "@/lib/plugins/disposer";
import type { DocumentViewEntry } from "@/lib/plugins/types";
import { createViewedDocument } from "@/lib/plugins/viewedDocument";

interface PluginDocumentViewProps extends DocumentFrameProps {
  view: DocumentViewEntry;
  filePath: string;
  content: string;
  /** Called when `mount()` throws, so the host can show the source instead. */
  onError: (view: DocumentViewEntry) => void;
}

/**
 * A document drawn by a plugin's view, inside the app's own scroller and
 * search. The plugin draws straight into the body element, so print and every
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
  const bodyRef = useRef<HTMLDivElement>(null);
  const [viewed] = useState(() => createViewedDocument(filePath, content));

  useEffect(() => viewed.setText(content), [viewed, content]);

  useEffect(() => {
    const body = bodyRef.current;
    /* v8 ignore start -- the ref is set whenever this effect runs */
    if (!body) return;
    /* v8 ignore stop */
    // Fresh per mount and removed whole: React clears a `ctx.markdown.mount`
    // after this cleanup, and must still find what it drew.
    const el = document.createElement("div");
    body.append(el);
    const bag = new DisposerBag();
    try {
      view.mount(el, viewed.document, (cleanup) => bag.add(cleanup));
    } catch (err) {
      console.error(`Plugin document view ${contributionKey(view)} threw in mount():`, err);
      onError(view);
    }
    return () => {
      bag.dispose();
      el.remove();
    };
  }, [view, viewed, onError]);

  return (
    <DocumentFrame contentRef={bodyRef} {...frame}>
      <div ref={bodyRef} className={`${DOCUMENT_VIEW_CLASS} px-8 pt-6`} />
    </DocumentFrame>
  );
}
