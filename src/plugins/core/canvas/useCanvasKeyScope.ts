import { type RefObject, useCallback, useEffect, useRef } from "react";

// A closing palette stays mounted, inert, until its exit animation settles.
const OPEN_MODAL = '[aria-modal="true"]:not([inert])';

/**
 * Tells whether a key heard on the document is meant for the canvas editor:
 * focus is inside it, or on <body> after the last press landed on it. Clicking
 * a card focuses nothing, and WebKit focuses no button on click, so <body>
 * alone does not say where the user was working.
 */
export function useCanvasKeyScope(editorRef: RefObject<HTMLElement | null>) {
  const pressedEditorRef = useRef(false);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Element;
      // A menu or dialog belongs to whatever opened it.
      if (target.closest(`[role="menu"], ${OPEN_MODAL}`)) return;
      pressedEditorRef.current = !!editorRef.current?.contains(target);
    };
    // Captured: cards stop their presses from propagating.
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [editorRef]);

  return useCallback(
    (e: KeyboardEvent) => {
      const target = e.target as Element;
      const isEditorFocus = !!editorRef.current?.contains(target);
      const isEditorPress = target === document.body && pressedEditorRef.current;
      if (!isEditorFocus && !isEditorPress) return false;
      if (target.closest("input, textarea, [contenteditable]")) return false;
      return !document.querySelector(OPEN_MODAL);
    },
    [editorRef],
  );
}
