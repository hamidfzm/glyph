import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UiRegistryApi } from "@/lib/plugins/types";
import { FitIcon } from "./FitIcon";
import { type Camera, fitCameraToNodes } from "./graphCanvas";
import { drawGraph, readGraphTheme } from "./graphDraw";
import { neighborIndex } from "./graphNeighbors";
import type { LayoutNode } from "./graphSimulation";
import type { WorkspaceGraph } from "./graphTypes";
import { loadGraphView, saveGraphView } from "./graphViewStore";
import { useElementSize } from "./useElementSize";
import { useGraphCamera } from "./useGraphCamera";
import { useGraphFocus } from "./useGraphFocus";
import { useGraphPointer } from "./useGraphPointer";
import { useGraphSimulation } from "./useGraphSimulation";
import { useGraphZoomCommands, type ZoomTarget } from "./useGraphZoomCommands";

interface GraphViewProps {
  /** Nodes and edges as the workspace index derived them. */
  graph: WorkspaceGraph;
  /**
   * Workspace root the view is remembered under. The graph tab unmounts
   * whenever another tab is in front, so its camera, auto-fit flag, focused
   * node and layout live in a store keyed by it.
   */
  persistKey?: string;
  /** One of the plugin's strings, in the app's current language. */
  t: (key: string) => string;
  /** Open a note from the graph, inside its workspace. */
  onOpenFile: (path: string) => void;
  onThemeChange: UiRegistryApi["onThemeChange"];
  zoomTarget: ZoomTarget;
}

// Force-directed picture of the open workspace: every markdown file is a
// node, every resolved wikilink an edge. Heavy lifting is delegated: the model
// to the workspace index, physics to useGraphSimulation, camera math and
// drawing to graphCanvas and graphDraw, so this component only wires canvas
// events.
//
// The view auto-frames the graph (centres + fits it) and keeps re-framing as
// the layout settles, until the first time the user pans, zooms, or drags a
// node; from then the camera is theirs until they hit "Reset view". Dragging a
// node pins it under the cursor and reheats the simulation, like Obsidian.
export function GraphView({
  graph,
  persistKey,
  t,
  onOpenFile,
  onThemeChange,
  zoomTarget,
}: GraphViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { ref: containerRef, size: viewport } = useElementSize<HTMLDivElement>();
  // Undirected adjacency for hover dimming. The edges are the index's answer;
  // this only indexes them for lookup.
  const neighbors = useMemo(() => neighborIndex(graph.edges), [graph.edges]);
  const { layout, version, reheat } = useGraphSimulation(graph, { persistKey });
  const camera = useGraphCamera(persistKey);
  const [theme, setTheme] = useState(() => readGraphTheme(document.documentElement));
  useEffect(
    () => onThemeChange(() => setTheme(readGraphTheme(document.documentElement))),
    [onThemeChange],
  );

  // Auto-fit follows the live layout until the user takes manual control.
  // Only honour a stored auto-fit when the layout actually resumed the shape it
  // was saved against; a layout that replayed from scratch would leave a manual
  // camera framing empty space.
  const [autoFit, setAutoFit] = useState(
    () => (persistKey && layout.reseeded ? loadGraphView(persistKey)?.autoFit : undefined) ?? true,
  );
  const autoFitRef = useRef(autoFit);
  useEffect(() => {
    autoFitRef.current = autoFit;
    if (persistKey) saveGraphView(persistKey, { autoFit });
  }, [autoFit, persistKey]);

  // The camera actually used to draw and hit-test: a live fit while auto-fit is
  // on, the user's camera once they take over. Recomputed as the layout moves
  // (version) so the framing tracks the animation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` forces a re-fit as d3 mutates node positions in place, while the layout reference itself is stable between frames
  const effectiveCamera = useMemo(
    () => (autoFit ? fitCameraToNodes(layout.nodes, viewport) : camera.camera),
    [autoFit, camera.camera, layout, version, viewport],
  );

  // The camera under the cursor right now (used inside event handlers, which
  // can fire before `effectiveCamera` re-memoises).
  const cameraNow = useCallback(
    (): Camera => (autoFitRef.current ? fitCameraToNodes(layout.nodes, viewport) : camera.camera),
    [camera.camera, layout, viewport],
  );

  // Switch from auto-fit to manual control, seeding the user's camera with the
  // current framing so nothing jumps.
  const takeManualControl = useCallback(() => {
    if (!autoFitRef.current) return;
    autoFitRef.current = false;
    camera.set(fitCameraToNodes(layout.nodes, viewport));
    setAutoFit(false);
  }, [camera, layout, viewport]);

  const { focusedId, focusNode, clearFocus, cancelMove } = useGraphFocus({
    camera,
    cameraNow,
    takeManualControl,
    layout,
    persistKey,
  });

  // A second press on the node already in focus is what opens it. Chromium
  // follows the Pointer Events spec and reports no click count on pointerup, and
  // touch reports none anywhere, so `clickCount` alone would never reach 2 on
  // Windows or Android. Clearing first beats the deferred camera move to the
  // punch, so opening never animates.
  const handleNodeClick = useCallback(
    (node: LayoutNode, clickCount: number) => {
      const opening = clickCount >= 2 || focusedId === node.id;
      if (!opening) {
        focusNode(node);
        return;
      }
      clearFocus();
      onOpenFile(node.id);
    },
    [clearFocus, focusNode, focusedId, onOpenFile],
  );

  const {
    hovered,
    dragging,
    clearHover,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
  } = useGraphPointer({
    canvasRef,
    layout,
    viewport,
    camera,
    cameraNow,
    takeManualControl,
    reheat,
    onNodeClick: handleNodeClick,
    onBackgroundClick: clearFocus,
    onCameraInterrupt: cancelMove,
  });

  // Hover previews on top of the focus and falls back to it on leave; both ride
  // the single highlight input `drawGraph` already dims around.
  const highlightId = hovered?.id ?? focusedId;

  // Redraw on every change that affects pixels: layout motion (version),
  // camera, highlight, viewport size, theme.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the redraw trigger: d3 mutates layout node positions in place, so neither the layout reference nor a manual camera changes between animation frames
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || viewport.width === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(viewport.width * dpr);
    canvas.height = Math.round(viewport.height * dpr);
    drawGraph(ctx, layout, {
      viewport,
      dpr,
      camera: effectiveCamera,
      theme,
      hoveredId: highlightId,
      neighbors,
    });
  }, [layout, version, effectiveCamera, highlightId, viewport, theme, neighbors]);

  const refit = useCallback(() => {
    clearFocus();
    autoFitRef.current = true;
    setAutoFit(true);
  }, [clearFocus]);

  useGraphZoomCommands({ zoomTarget, camera, viewport, takeManualControl, refit });

  if (graph.nodes.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center" data-print-hide="true">
        <p className="text-sm text-[var(--color-text-tertiary)]">{t("emptyState")}</p>
      </div>
    );
  }

  const cursor = dragging ? "grabbing" : hovered ? "pointer" : "grab";

  return (
    <div ref={containerRef} className="relative flex-1 overflow-hidden" data-print-hide="true">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t("label")}
        className="absolute inset-0 touch-none"
        style={{ width: viewport.width, height: viewport.height, cursor }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={clearHover}
      />
      <button
        type="button"
        onClick={refit}
        disabled={autoFit}
        className="absolute top-3 end-3 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border border-[var(--color-border)] bg-[var(--color-surface-secondary)] text-[var(--color-text-secondary)] enabled:hover:text-[var(--color-text-primary)] disabled:opacity-40"
        title={t("reset")}
      >
        <FitIcon className="w-3.5 h-3.5" />
        {t("resetView")}
      </button>
      {hovered && (
        <div
          className="absolute pointer-events-none px-2 py-1 text-xs rounded border border-[var(--color-border)] bg-[var(--color-surface-secondary)] text-[var(--color-text-secondary)] max-w-[60%] truncate"
          style={{ left: hovered.x + 12, top: hovered.y + 12 }}
        >
          {hovered.id}
        </div>
      )}
    </div>
  );
}
