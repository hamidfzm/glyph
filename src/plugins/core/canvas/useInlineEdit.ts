import { type RefObject, useCallback, useEffect, useRef } from "react";
import { useCanvasHost } from "./canvasContext";

interface UseInlineEditOptions {
  fieldRef: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  /** Whether the field is on screen. */
  editing: boolean;
  onCommit: (value: string) => void;
  /** The field has the focus: the edit goes on. */
  onResume: () => void;
  /** The edit ended with nothing new to commit. */
  onClose: () => void;
}

/**
 * An edit in a text field on the board, which commits what was typed when it
 * ends, unless it was discarded. Enter and blur commit at once. Every other end
 * (a click on the stage, another card, view mode, the tab closing) removes the
 * field without a blur, and commits too.
 *
 * The app takes the focus away and gives it back at once to save or export what
 * is being typed, so a field that is focused again before React has removed it
 * stays, and what is typed next is committed in its turn.
 */
export function useInlineEdit({
  fieldRef,
  editing,
  onCommit,
  onResume,
  onClose,
}: UseInlineEditOptions) {
  const { openEdits } = useCanvasHost();
  // Tracked outside the DOM: the field is gone by the time some edits end.
  const valueRef = useRef("");
  const committedRef = useRef("");
  const openRef = useRef(false);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  /** Commit what was typed since the last commit; false when there is nothing. */
  const flush = useCallback(() => {
    if (!openRef.current || committedRef.current === valueRef.current) return false;
    committedRef.current = valueRef.current;
    onCommitRef.current(valueRef.current);
    return true;
  }, []);

  useEffect(() => {
    const field = fieldRef.current;
    if (!editing || !field) return;
    valueRef.current = field.value;
    committedRef.current = field.value;
    openRef.current = true;
    field.focus();
    field.select();
    openEdits.add(flush);
    return () => {
      openEdits.delete(flush);
      flush();
      openRef.current = false;
    };
  }, [editing, fieldRef, openEdits, flush]);

  return {
    commit: () => {
      if (!flush()) onClose();
    },
    /** Forget what was typed. */
    discard: () => {
      openRef.current = false;
    },
    setValue: (value: string) => {
      valueRef.current = value;
    },
    resume: () => {
      if (openRef.current) onResume();
    },
  };
}
