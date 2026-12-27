import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
} from "react";
import type { Disposer } from "@/lib/plugins/types";
import { CanvasEdgeLabelEditor } from "./CanvasEdgeLabelEditor";
import { CanvasEdges } from "./CanvasEdges";
import { CanvasEditableNode } from "./CanvasEditableNode";
import { CanvasError } from "./CanvasError";
import { CanvasSelectionToolbar } from "./CanvasSelectionToolbar";
import { CanvasToolbar } from "./CanvasToolbar";
import { useCanvasHost } from "./canvasContext";
import {
  buildCanvasMenuItems,
  type CanvasMenuActions,
  type CanvasMenuTarget,
} from "./canvasMenuItems";
import { edgeMidpoint, inferSide, nodesBoundingBox, type Point } from "./geometry";
import { newCanvasId } from "./ids";
import { addEdge, updateTextNode } from "./mutations";
import { toggleTaskAtLine } from "./taskList";
import type { CanvasNode, NodeSide } from "./types";
import { useCanvasDocument } from "./useCanvasDocument";
import { useCanvasEditing } from "./useCanvasEditing";
import { useCanvasGestures } from "./useCanvasGestures";
import { useCanvasViewport } from "./useCanvasViewport";
import { screenToWorld } from "./viewport";

interface CanvasEditorProps {
  content: string;
  /** Persist a finished edit (serialized canvas JSON) into the tab pipeline. */
  /** Takes an edit made to the board of the text `base`; false when it did not land. */
  onChange: (serialized: string, base: string) => boolean;
  /** Keeps the pan/zoom transform across view/edit mode switches. */
  viewportKey?: string;
}

// Editable canvas board: select, move, resize, recolour, create/delete nodes
// and edges, and edit text inline. The pointer-gesture state machine lives in
// useCanvasGestures and the selection plus discrete operations in
// useCanvasEditing; this component wires them to the stage and the toolbars.
export function CanvasEditor({ content, onChange, viewportKey }: CanvasEditorProps) {
  const { t, showContextMenu } = useCanvasHost();
  const { viewport, restored, stageRef, panBy, zoomBy, fitTo, toStagePoint } =
    useCanvasViewport(viewportKey);
  const { error, data, setData, commit } = useCanvasDocument(content, onChange);
  const editorRef = useRef<HTMLDivElement>(null);

  const {
    dataRef,
    selection,
    selectedEdge,
    editingId,
    editingEdgeId,
    setEditingId,
    setEditingEdgeId,
    clearSelection,
    selectNode,
    selectEdge,
    addNodeAt,
    deleteNode,
    deleteEdge,
    deleteSelection,
    recolor,
    setNodeColor,
    commitText,
    closeText,
    commitEdgeLabel,
    closeEdgeLabel,
  } = useCanvasEditing({ data, commit, viewport, stageRef, editorRef });

  const worldAt = (e: { clientX: number; clientY: number }): Point =>
    screenToWorld(viewport, toStagePoint(e.clientX, e.clientY));

  const gestures = useCanvasGestures({
    stageRef,
    worldAt,
    panBy,
    getData: () => dataRef.current,
    setLive: setData,
    commit,
    selection,
    onStageDown: clearSelection,
    onConnect: (fromId, fromSide, target) => {
      const from = dataRef.current.nodes.find((n) => n.id === fromId);
      const toSide = from
        ? inferSide(target, from)
        : // v8 ignore next -- defensive: from is the connect origin node, always found
          "left";
      commit(
        addEdge(dataRef.current, {
          id: newCanvasId(),
          fromNode: fromId,
          fromSide,
          toNode: target.id,
          toSide,
        }),
      );
    },
  });

  const closeMenuRef = useRef<Disposer | null>(null);
  useEffect(() => () => closeMenuRef.current?.(), []);

  // Right-click menu. preventDefault marks the event as claimed so the
  // app-level handler leaves it alone; stopPropagation keeps a node's menu
  // from also opening the stage's. Creation lands at the clicked world point.
  const openMenu = (e: ReactMouseEvent, target: CanvasMenuTarget) => {
    e.preventDefault();
    e.stopPropagation();
    const at = worldAt(e);
    const actions: CanvasMenuActions = {
      createNode: (type) => addNodeAt(type, at),
      startEdit: setEditingId,
      editEdgeLabel: setEditingEdgeId,
      setNodeColor,
      deleteNode,
      deleteEdge,
    };
    const items = buildCanvasMenuItems(target, actions, t);
    closeMenuRef.current = showContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  const boundingBox = useMemo(() => nodesBoundingBox(data.nodes), [data.nodes]);

  // Fit the board once on mount — unless a persisted viewport was restored
  // (switching from view mode keeps the user's viewpoint instead).
  const didFit = useRef(restored);
  useEffect(() => {
    if (!didFit.current) {
      didFit.current = true;
      fitTo(boundingBox);
    }
  }, [boundingBox, fitTo]);

  if (error !== null) return <CanvasError detail={error} />;

  const groups = data.nodes.filter((n) => n.type === "group");
  const items = data.nodes.filter((n) => n.type !== "group");
  const editingEdge = editingEdgeId
    ? (data.edges.find((ed) => ed.id === editingEdgeId) ?? null)
    : null;
  const editingEdgeAt = editingEdge ? edgeMidpoint(data.nodes, editingEdge) : null;

  const nodeHandlers = (node: CanvasNode) => ({
    selected: selection.has(node.id),
    editing: editingId === node.id,
    onSelect: (e: ReactPointerEvent) => selectNode(node.id, e.shiftKey),
    onMoveStart: (e: ReactPointerEvent) => gestures.startMove(node.id, e),
    onResizeStart: (e: ReactPointerEvent) => gestures.startResize(node.id, e),
    onConnectStart: (side: NodeSide, e: ReactPointerEvent) =>
      gestures.startConnect(node.id, side, e),
    onStartEdit: () => setEditingId(node.id),
    onTextCommit: (v: string) => commitText(node.id, v),
    onEditCancel: () => closeText(node.id),
    onContextMenu: (e: ReactMouseEvent) => {
      selectNode(node.id, false);
      openMenu(e, { kind: "node", node });
    },
    onTaskToggle: (line: number) => {
      const current = dataRef.current.nodes.find((n) => n.id === node.id);
      /* v8 ignore start -- defensive: checkboxes only render inside text cards */
      if (current?.type !== "text") return;
      /* v8 ignore stop */
      commit(updateTextNode(dataRef.current, node.id, toggleTaskAtLine(current.text, line)));
    },
  });

  return (
    <div ref={editorRef} className="glyph-canvas" data-editing>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the stage is a custom spatial surface (pan by drag, double-click to create); keyboard users create nodes via the toolbar buttons below */}
      <div
        ref={stageRef}
        className="glyph-canvas-stage"
        {...gestures.stageHandlers}
        onDoubleClick={(e) => addNodeAt("text", worldAt(e))}
        onContextMenu={(e) => openMenu(e, { kind: "stage" })}
      >
        <div
          className="glyph-canvas-world"
          style={{
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          }}
        >
          {groups.map((node) => (
            <CanvasEditableNode key={node.id} node={node} {...nodeHandlers(node)} />
          ))}

          <CanvasEdges
            nodes={data.nodes}
            edges={data.edges}
            selectedId={selectedEdge}
            onSelectEdge={selectEdge}
            onEdgeContextMenu={(id, e) => {
              selectEdge(id);
              openMenu(e, { kind: "edge", id });
            }}
            onEdgeDoubleClick={(id) => {
              selectEdge(id);
              setEditingEdgeId(id);
            }}
          />

          {editingEdge && editingEdgeAt && (
            <CanvasEdgeLabelEditor
              at={editingEdgeAt}
              initial={editingEdge.label ?? ""}
              onCommit={(v) => commitEdgeLabel(editingEdge.id, v)}
              onResume={() => setEditingEdgeId(editingEdge.id)}
              onCancel={() => closeEdgeLabel(editingEdge.id)}
            />
          )}

          {gestures.tempEdge && (
            <svg className="glyph-canvas-edges" width={1} height={1} aria-hidden>
              <title>New connection</title>
              <line
                x1={gestures.tempEdge.from.x}
                y1={gestures.tempEdge.from.y}
                x2={gestures.tempEdge.to.x}
                y2={gestures.tempEdge.to.y}
                className="glyph-canvas-temp-edge"
              />
            </svg>
          )}

          {items.map((node) => (
            <CanvasEditableNode key={node.id} node={node} {...nodeHandlers(node)} />
          ))}
        </div>
      </div>

      {(selection.size > 0 || selectedEdge) && (
        <CanvasSelectionToolbar
          count={selection.size}
          onSetColor={selectedEdge ? () => undefined : recolor}
          onDelete={deleteSelection}
        />
      )}

      <CanvasToolbar
        zoom={viewport.zoom}
        onZoomIn={() => zoomBy(1.2)}
        onZoomOut={() => zoomBy(1 / 1.2)}
        onFit={() => fitTo(boundingBox)}
        onAdd={addNodeAt}
      />
    </div>
  );
}
