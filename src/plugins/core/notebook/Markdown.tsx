import { useLayoutEffect, useRef } from "react";
import { useNotebookHost } from "./notebookContext";

interface MarkdownProps {
  content: string;
  className: string;
}

/** Markdown drawn by the app, so a cell looks like any other document. */
export function Markdown({ content, className }: MarkdownProps) {
  const { mountMarkdown, filePath } = useNotebookHost();
  const ref = useRef<HTMLDivElement>(null);

  // A layout effect, so a cell's old and new markdown swap in one app render.
  useLayoutEffect(() => {
    const el = ref.current;
    /* v8 ignore start -- the ref is set whenever this effect runs */
    if (!el) return;
    /* v8 ignore stop */
    return mountMarkdown(el, content, { filePath });
  }, [mountMarkdown, content, filePath]);

  return <div ref={ref} className={`markdown-body ${className}`} />;
}
