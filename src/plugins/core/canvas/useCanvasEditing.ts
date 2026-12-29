import { type RefObject, useEffect, useRef, useState } from "react";
import { useCanvasHost } from "./canvasContext";
import type { Point } from "./geometry";
import { newCanvasId } from "./ids";
import {
  addNode,
  removeEdge,
  removeNodes,
  setNodesColor,
  updateEdgeLabel,
  updateGroupLabel,
  updateLinkUrl,
  updateTextNode,
} from "./mutations";
import type { CanvasData, CanvasNode } from "./types";
import { useCanvasKeyScope } from "./useCanvasKeyScope";
import { screenToWorld, type Viewport } from "./viewport";

export type CreatableType = "text" | "group" | "link";

/** Default sizes for freshly created nodes, per type. */
const NEW_NODE_SIZE: Record<CreatableType, { width: number; height: number }> = {
  text: { width: 250, height: 120 },
  group: { width: 420, height: 300 },
  link: { width: 320, height: 64 },
};

/** Puts what was typed into a card of each type. */
const UPDATE_TYPED = { text: updateTextNode, group: updateGroupLabel, link: updateLinkUrl };

interface UseCanvasEditingOptions {
  data: CanvasData;
  /** False, changing nothing, when the file is no canvas any more or has newer text. */
  commit: (next: CanvasData) => boolean;
  viewport: Viewport;
  stageRef: RefObject<HTMLDivElement | null>;
  editorRef: RefObject<HTMLDivElement | null>;
}

/**
 * What is selected or being edited on the board, plus the discrete operations
 * that act on it: create, delete, recolour, and commit inline text. Pointer
 * gestures live in `useCanvasGestures`.
 */
export function useCanvasEditing({
  data,
  commit,
  viewport,
  stageRef,
  editorRef,
}: UseCanvasEditingOptions) {
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const { onTextLost, openEdits } = useCanvasHost();

  // A change on disk or an undo can take away what is selected or being edited.
  // Forgotten while rendering, so it is not picked up again should it return.
  const isCard = (id: string | null) => data.nodes.some((node) => node.id === id);
  const isConnection = (id: string | null) => data.edges.some((edge) => edge.id === id);
  if (![...selection].every(isCard)) setSelection(new Set([...selection].filter(isCard)));
  if (selectedEdge && !isConnection(selectedEdge)) setSelectedEdge(null);
  if (editingId && !isCard(editingId)) setEditingId(null);
  if (editingEdgeId && !isConnection(editingEdgeId)) setEditingEdgeId(null);

  // Deferred callbacks (gestures, menu actions, the Delete-key handler) read
  // the board through this ref so they always act on the current data even
  // when they fire after a re-render they did not observe.
  const dataRef = useRef(data);
  dataRef.current = data;

  const clearSelection = () => {
    setSelection(new Set());
    setSelectedEdge(null);
    setEditingId(null);
    setEditingEdgeId(null);
  };

  const selectNode = (id: string, additive: boolean) => {
    setSelectedEdge(null);
    setSelection((prev) => {
      if (!additive) return prev.has(id) && prev.size === 1 ? prev : new Set([id]);
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectEdge = (id: string) => {
    setSelectedEdge(id);
    setSelection(new Set());
  };

  // Create a node centred on `at` (world coordinates), defaulting to the
  // middle of the stage, then immediately open it for inline naming.
  const addNodeAt = (type: CreatableType, at?: Point) => {
    const stage = stageRef.current;
    const center =
      at ??
      (stage
        ? screenToWorld(viewport, { x: stage.clientWidth / 2, y: stage.clientHeight / 2 })
        : // v8 ignore next -- defensive: stageRef is always attached once rendered
          { x: 0, y: 0 });
    const size = NEW_NODE_SIZE[type];
    const id = newCanvasId();
    const base = {
      id,
      x: Math.round(center.x - size.width / 2),
      y: Math.round(center.y - size.height / 2),
      ...size,
    };
    const node: CanvasNode =
      type === "text"
        ? { ...base, type, text: "" }
        : type === "group"
          ? { ...base, type }
          : { ...base, type, url: "" };
    commit(addNode(dataRef.current, node));
    setSelection(new Set([id]));
    setEditingId(id);
  };

  // A field still open on what is deleted commits first, so undo brings its text
  // back too and it does not read as lost.
  const endEdits = () => {
    for (const end of openEdits) end();
  };

  const deleteNode = (id: string) => {
    endEdits();
    commit(removeNodes(dataRef.current, new Set([id])));
    setSelection(new Set());
  };

  const deleteEdge = (id: string) => {
    endEdits();
    commit(removeEdge(dataRef.current, id));
    setSelectedEdge(null);
  };

  const deleteSelection = () => {
    endEdits();
    if (selectedEdge) {
      deleteEdge(selectedEdge);
      /* v8 ignore start -- defensive: toolbar only renders with an edge or node selected */
    } else if (selection.size > 0) {
      /* v8 ignore stop */
      commit(removeNodes(dataRef.current, selection));
      setSelection(new Set());
    }
  };

  const recolor = (color: string | undefined) =>
    commit(setNodesColor(dataRef.current, selection, color));

  const setNodeColor = (id: string, color: string | undefined) =>
    commit(setNodesColor(dataRef.current, new Set([id]), color));

  // An edit that ended because another began leaves that one open.
  const closeText = (id: string) => setEditingId((current) => (current === id ? null : current));
  const closeEdgeLabel = (id: string) =>
    setEditingEdgeId((current) => (current === id ? null : current));

  const commitTyped = (next: CanvasData) => {
    const isCommitted = commit(next);
    // What ended the edit may change the board next, before a render.
    if (isCommitted) dataRef.current = next;
    return isCommitted;
  };

  // Both read through dataRef: an edit can end in its field's unmount cleanup,
  // after a change on disk took the card or the connection away.
  const commitText = (id: string, value: string) => {
    const node = dataRef.current.nodes.find((n) => n.id === id);
    const update = node && node.type !== "file" && UPDATE_TYPED[node.type];
    if (!update || !commitTyped(update(dataRef.current, id, value))) onTextLost(value);
    closeText(id);
  };

  const commitEdgeLabel = (id: string, value: string) => {
    const isDrawn = dataRef.current.edges.some((edge) => edge.id === id);
    if (!isDrawn || !commitTyped(updateEdgeLabel(dataRef.current, id, value))) onTextLost(value);
    closeEdgeLabel(id);
  };

  const isCanvasKey = useCanvasKeyScope(editorRef);

  // Delete/Backspace removes the selection. Bound on the document (like the
  // app's undo/redo shortcut) so the stage needs no tabIndex.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (editingId) return;
      if (!isCanvasKey(e)) return;
      if (selectedEdge) {
        e.preventDefault();
        commit(removeEdge(dataRef.current, selectedEdge));
        setSelectedEdge(null);
      } else if (selection.size > 0) {
        e.preventDefault();
        commit(removeNodes(dataRef.current, selection));
        setSelection(new Set());
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [selection, selectedEdge, editingId, commit, isCanvasKey]);

  return {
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
  };
}
