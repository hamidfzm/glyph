import { type RefObject, useCallback, useEffect, useRef } from "react";
import { useCanvasHost } from "./canvasContext";

interface UseInlineEditOptions {
  fieldRef: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  /** Whether the field is on screen. */
  editing: boolean;
  onCommit: (value: string) => void;
}

/**
 * An edit in a text field on the board that ends in exactly one commit, or none
 * once discarded. Enter and blur commit at once. Every other end (a click on
 * the stage, another card, view mode, the tab closing) removes the field
 * without a blur, and commits what was typed too.
 */
export function useInlineEdit({ fieldRef, editing, onCommit }: UseInlineEditOptions) {
  const { openEdits } = useCanvasHost();
  // Tracked outside the DOM: the field is gone by the time some edits end.
  const valueRef = useRef("");
  const doneRef = useRef(true);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  const commit = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCommitRef.current(valueRef.current);
  }, []);

  useEffect(() => {
    const field = fieldRef.current;
    if (!editing || !field) return;
    valueRef.current = field.value;
    doneRef.current = false;
    field.focus();
    field.select();
    openEdits.add(commit);
    return () => {
      openEdits.delete(commit);
      commit();
    };
  }, [editing, fieldRef, openEdits, commit]);

  return {
    commit,
    /** Forget what was typed. */
    discard: () => {
      doneRef.current = true;
    },
    setValue: (value: string) => {
      valueRef.current = value;
    },
  };
}
