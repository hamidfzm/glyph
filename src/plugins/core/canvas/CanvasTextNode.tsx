import { useLayoutEffect, useRef } from "react";
import { useCanvasHost } from "./canvasContext";

interface CanvasTextNodeProps {
  text: string;
  /** Toggle a task-list checkbox at a 1-based line of the text. */
  onTaskToggle?: (line: number) => void;
}

/** A card's markdown, drawn by the app so it looks like any other document. */
export function CanvasTextNode({ text, onTaskToggle }: CanvasTextNodeProps) {
  const { mountMarkdown, filePath } = useCanvasHost();
  const ref = useRef<HTMLDivElement>(null);

  // Read through a ref: the board makes a new handler on every render, and
  // mounting again would replace the checkbox between the press that selects
  // the card and the release that clicks it.
  const onTaskToggleRef = useRef(onTaskToggle);
  onTaskToggleRef.current = onTaskToggle;
  const canToggle = onTaskToggle !== undefined;

  // A layout effect, so a card's old and new markdown swap in one app render.
  useLayoutEffect(() => {
    const el = ref.current;
    /* v8 ignore start -- the ref is set whenever this effect runs */
    if (!el) return;
    /* v8 ignore stop */
    return mountMarkdown(el, text, {
      filePath,
      onTaskToggle: canToggle ? (line) => onTaskToggleRef.current?.(line) : undefined,
    });
  }, [mountMarkdown, text, filePath, canToggle]);

  // markdown-body gives the card the document's styling (headings, lists, code
  // blocks); canvas.css strips its page chrome.
  return <div ref={ref} className="glyph-canvas-node-text markdown-body" />;
}
