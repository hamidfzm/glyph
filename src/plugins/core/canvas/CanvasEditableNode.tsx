import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useRef,
} from "react";
import { CanvasNodeChrome } from "./CanvasNodeChrome";
import { CanvasNodeView } from "./CanvasNodeView";
import { useCanvasHost } from "./canvasContext";
import { canvasColorToCss } from "./color";
import { editPlaceholderKey, editValue } from "./nodeText";
import type { CanvasNode, NodeSide } from "./types";
import { useInlineEdit } from "./useInlineEdit";

interface CanvasEditableNodeProps {
  node: CanvasNode;
  selected: boolean;
  editing: boolean;
  onSelect: (e: ReactPointerEvent) => void;
  onMoveStart: (e: ReactPointerEvent) => void;
  onResizeStart: (e: ReactPointerEvent) => void;
  onConnectStart: (side: NodeSide, e: ReactPointerEvent) => void;
  onStartEdit: () => void;
  onTextCommit: (value: string) => void;
  onEditCancel: () => void;
  onContextMenu: (e: ReactMouseEvent) => void;
  onTaskToggle: (line: number) => void;
}

// A node in edit mode: the read-only content plus selection chrome, a
// bottom-right resize handle, four side connectors for drawing edges, and an
// inline textarea for editing text bodies, group labels, and link URLs.
// The chrome hangs outside the border, so clipping happens on the inner
// content wrapper, never on the node itself.
export function CanvasEditableNode(props: CanvasEditableNodeProps) {
  const { t } = useCanvasHost();
  const { node, selected, editing } = props;
  const editable = node.type !== "file";
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const edit = useInlineEdit({
    fieldRef: textRef,
    editing,
    onCommit: props.onTextCommit,
    onResume: props.onStartEdit,
    onClose: props.onEditCancel,
  });

  const handleKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      edit.discard();
      props.onEditCancel();
    }
    // ⌘/Ctrl+Enter commits multi-line text; for single-line values (group
    // label, link URL) plain Enter commits too.
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey || node.type !== "text")) {
      e.preventDefault();
      edit.commit();
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a canvas card is a custom spatial surface — selection/move via pointer, double-click to edit; keyboard editing is reached via the selection and inline textarea
    <div
      className="glyph-canvas-node"
      data-type={node.type}
      data-selected={selected || undefined}
      style={{
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
        borderColor: canvasColorToCss(node.color),
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        props.onSelect(e);
        if (!editing) props.onMoveStart(e);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (editable) props.onStartEdit();
      }}
      onContextMenu={props.onContextMenu}
    >
      {editing && editable && (
        <textarea
          ref={textRef}
          className="glyph-canvas-node-editor"
          defaultValue={editValue(node)}
          placeholder={t(editPlaceholderKey(node))}
          onChange={(e) => {
            edit.setValue(e.target.value);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onBlur={edit.commit}
          onFocus={edit.resume}
          onKeyDown={handleKeyDown}
        />
      )}
      {/* Drawn under the field too, where the styles hide it: an export copies it. */}
      <div className="glyph-canvas-node-content">
        <CanvasNodeView node={node} interactive={false} onTaskToggle={props.onTaskToggle} />
      </div>

      {selected && !editing && (
        <CanvasNodeChrome
          onConnectStart={props.onConnectStart}
          onResizeStart={props.onResizeStart}
        />
      )}
    </div>
  );
}
