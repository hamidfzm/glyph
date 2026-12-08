import { useCallback, useEffect, useRef, useState } from "react";
import { markdownOutline } from "@/lib/markdown/outline";
import type { RemarkPlugins } from "@/lib/markdown/pipeline";
import { useRemarkPlugins } from "./useRemarkPlugins";

export interface TocEntry {
  id: string;
  text: string;
  level: number;
}

interface TableOfContentsOptions {
  content: string | null;
  path?: string;
  /** The document is open in an editor, so its edits come a keystroke at a time. */
  isEditing?: boolean;
}

interface Outline {
  path: string | undefined;
  content: string | null;
  remarkPlugins: RemarkPlugins;
  entries: TocEntry[];
  costMs: number;
}

const MIN_PAUSE_MS = 300;
// A run blocks typing, so one that took long waits for a longer pause.
const PAUSE_PER_COST = 4;

function outlineOf(
  path: string | undefined,
  content: string | null,
  remarkPlugins: RemarkPlugins,
): Outline {
  const started = performance.now();
  const entries = content ? markdownOutline(content, remarkPlugins) : [];
  return { path, content, remarkPlugins, entries, costMs: performance.now() - started };
}

/**
 * The headings of the document at `path`. `entries` follows typing once it
 * pauses, since a run parses the whole document; `readEntries` answers for the
 * text as it is now.
 */
export function useTableOfContents({ content, path, isEditing = false }: TableOfContentsOptions): {
  entries: TocEntry[];
  readEntries: () => TocEntry[];
} {
  const remarkPlugins = useRemarkPlugins(content ?? "");
  const [outline, setOutline] = useState(() => outlineOf(path, content, remarkPlugins));

  const isSamePath = outline.path === path;
  const isSameText = outline.content === content;
  const isCurrent = isSamePath && isSameText && outline.remarkPlugins === remarkPlugins;
  const isTyping = isEditing && isSamePath && outline.content !== null && content !== null;
  // Set while rendering, so no document shows under another one's outline.
  if (!isCurrent && !isTyping) setOutline(outlineOf(path, content, remarkPlugins));

  useEffect(() => {
    if (isCurrent) return;
    const pause = Math.max(MIN_PAUSE_MS, outline.costMs * PAUSE_PER_COST);
    const timer = setTimeout(() => setOutline(outlineOf(path, content, remarkPlugins)), pause);
    return () => clearTimeout(timer);
  }, [isCurrent, outline.costMs, path, content, remarkPlugins]);

  const readRef = useRef(() => outline.entries);
  readRef.current = () =>
    isCurrent ? outline.entries : outlineOf(path, content, remarkPlugins).entries;
  const readEntries = useCallback(() => readRef.current(), []);

  return { entries: outline.entries, readEntries };
}
