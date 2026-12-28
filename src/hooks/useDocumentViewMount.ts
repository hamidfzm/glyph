import { type RefObject, useEffect, useRef } from "react";
import { contributionKey } from "@/lib/plugins/contributionKey";
import { DisposerBag } from "@/lib/plugins/disposer";
import type { DocumentViewEntry } from "@/lib/plugins/types";
import {
  createViewedDocument,
  type ViewedDocumentHandle,
  type ViewedMode,
} from "@/lib/plugins/viewedDocument";

interface DocumentViewMountOptions {
  view: DocumentViewEntry;
  filePath: string;
  content: string;
  mode: ViewedMode;
  /** Takes an editable view's edit; false when it did not land. */
  onCommit?: (text: string) => boolean;
  /** Called when `mount()` throws, so the host can show the source instead. */
  onError: (view: DocumentViewEntry) => void;
}

/**
 * Mounts a plugin's document view inside the element the returned ref is put
 * on. Use it in a component keyed by file: the view is told of new text and of
 * another mode, not of another path.
 */
export function useDocumentViewMount(
  options: DocumentViewMountOptions,
): RefObject<HTMLDivElement | null> {
  const { view, filePath, content, mode, onError } = options;
  const hostRef = useRef<HTMLDivElement>(null);
  const viewedRef = useRef<ViewedDocumentHandle | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const host = hostRef.current;
    /* v8 ignore start -- the ref is set whenever this effect runs */
    if (!host) return;
    /* v8 ignore stop */
    const latest = optionsRef.current;
    const viewed = createViewedDocument(filePath, {
      text: latest.content,
      mode: latest.mode,
      onCommit:
        latest.onCommit &&
        ((text) =>
          optionsRef.current.onCommit?.(text) ??
          /* v8 ignore next -- a view stays editable for as long as it is mounted */
          false),
    });
    viewedRef.current = viewed;
    // Fresh per mount and removed whole: React clears a `ctx.markdown.mount`
    // after this cleanup, and must still find what it drew.
    const el = document.createElement("div");
    if (view.editable) el.className = "absolute inset-0";
    host.append(el);
    const bag = new DisposerBag();
    try {
      view.mount(el, viewed.document, (cleanup) => bag.add(cleanup));
    } catch (err) {
      console.error(`Plugin document view ${contributionKey(view)} threw in mount():`, err);
      onError(view);
    }
    return () => {
      bag.dispose();
      // After the cleanups, which commit what was still being typed.
      viewed.close();
      el.remove();
    };
  }, [view, filePath, onError]);

  useEffect(() => viewedRef.current?.setText(content), [content]);
  useEffect(() => viewedRef.current?.setMode(mode), [mode]);

  return hostRef;
}
