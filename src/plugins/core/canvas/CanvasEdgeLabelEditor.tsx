import { type KeyboardEvent as ReactKeyboardEvent, useRef } from "react";
import { useCanvasHost } from "./canvasContext";
import type { Point } from "./geometry";
import { useInlineEdit } from "./useInlineEdit";

interface CanvasEdgeLabelEditorProps {
  /** World-space midpoint of the edge; the input centres itself on it. */
  at: Point;
  initial: string;
  onCommit: (value: string) => void;
  onResume: () => void;
  onCancel: () => void;
}

// Inline editor for an edge's label, floated over the edge midpoint.
export function CanvasEdgeLabelEditor({
  at,
  initial,
  onCommit,
  onResume,
  onCancel,
}: CanvasEdgeLabelEditorProps) {
  const { t } = useCanvasHost();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const edit = useInlineEdit({
    fieldRef: inputRef,
    editing: true,
    onCommit,
    onResume,
    onClose: onCancel,
  });

  const handleKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      edit.discard();
      onCancel();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      edit.commit();
    }
  };

  return (
    <input
      ref={inputRef}
      className="glyph-canvas-edge-label-editor"
      style={{ left: at.x, top: at.y }}
      defaultValue={initial}
      placeholder={t("canvasEdge.labelPlaceholder")}
      aria-label={t("canvasEdge.labelAria")}
      onChange={(e) => {
        edit.setValue(e.target.value);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={edit.commit}
      onFocus={edit.resume}
      onKeyDown={handleKeyDown}
    />
  );
}
