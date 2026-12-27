import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { tryParseCanvas } from "./parse";
import { serializeCanvas } from "./serialize";
import type { CanvasData } from "./types";

const EMPTY: CanvasData = { nodes: [], edges: [] };

interface UseCanvasDocument {
  /** Why the file is no board, or null when it is one. */
  error: string | null;
  data: CanvasData;
  /** Counts the times the board was replaced from outside: a change on disk, undo or redo. */
  getRevision: () => number;
  /** Update the working board WITHOUT persisting, for live drag/resize frames. */
  setData: (next: CanvasData) => void;
  /** Persist a finished edit: serialize and push the JSON upstream (autosave + undo history). False, changing nothing, when it did not land. */
  commit: (next: CanvasData) => boolean;
}

/**
 * Bridges the canvas board to the tab's text-content pipeline. The board is
 * edited as a `CanvasData`, but persistence, autosave, and undo/redo all work
 * on the serialized JSON string (exactly like the markdown editor's text). We
 * re-parse `content` only when it changes from the OUTSIDE (undo/redo or an
 * external file reload), and our own commits set `lastSerialized` first so the
 * echo of `content` updating to our output doesn't clobber local state mid-edit.
 */
export function useCanvasDocument(
  content: string,
  onCommit: (serialized: string, base: string) => boolean,
): UseCanvasDocument {
  const parsed = useMemo(() => tryParseCanvas(content), [content]);
  const [data, setData] = useState<CanvasData>(parsed.data ?? EMPTY);
  const lastSerialized = useRef<string>(content);
  const revisionRef = useRef(0);
  const getRevision = useCallback(() => revisionRef.current, []);

  useEffect(() => {
    if (content !== lastSerialized.current) {
      lastSerialized.current = content;
      revisionRef.current += 1;
      setData(parsed.data ?? EMPTY);
    }
  }, [content, parsed]);

  // A file that is no board is left as it is: a card still being typed when the
  // file changed underneath it would otherwise replace the whole file.
  const canCommitRef = useRef(true);
  canCommitRef.current = parsed.error === null;

  const commit = useCallback(
    (next: CanvasData) => {
      if (!canCommitRef.current) return false;
      const serialized = serializeCanvas(next);
      if (onCommit(serialized, lastSerialized.current) === false) return false;
      lastSerialized.current = serialized;
      setData(next);
      return true;
    },
    [onCommit],
  );

  return { error: parsed.error, data, getRevision, setData, commit };
}
