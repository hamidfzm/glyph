import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CanvasEdges } from "./CanvasEdges";
import { CanvasError } from "./CanvasError";
import { CanvasNodeView } from "./CanvasNodeView";
import { CanvasToolbar } from "./CanvasToolbar";
import { canvasColorToCss } from "./color";
import { nodesBoundingBox } from "./geometry";
import { updateTextNode } from "./mutations";
import { tryParseCanvas } from "./parse";
import { serializeCanvas } from "./serialize";
import { toggleTaskAtLine } from "./taskList";
import { useCanvasViewport } from "./useCanvasViewport";

interface CanvasViewerProps {
  content: string;
  /** Persist a checkbox toggle (the only edit view mode allows). */
  /** Takes an edit made to the board of the text `base`; false when it did not land. */
  onChange: (serialized: string, base: string) => boolean;
  /** Keeps the pan/zoom transform across view/edit mode switches. */
  viewportKey?: string;
}

// Read-only canvas stage: parses the .canvas content, lays nodes out in an
// infinite pan/zoom world, and draws edges between them. Groups render behind
// edges, edges behind nodes. Editing interactions are layered on separately.
export function CanvasViewer({ content, onChange, viewportKey }: CanvasViewerProps) {
  const { viewport, restored, stageRef, panBy, zoomBy, fitTo } = useCanvasViewport(viewportKey);

  const { data, error } = useMemo(() => tryParseCanvas(content), [content]);
  const boundingBox = useMemo(() => (data ? nodesBoundingBox(data.nodes) : null), [data]);

  // Fit the board to the viewport once, after the first successful parse —
  // unless a persisted viewport was restored, in which case the user's last
  // viewpoint wins over a recentre.
  const didFit = useRef(restored);
  useEffect(() => {
    if (data && !didFit.current) {
      didFit.current = true;
      fitTo(boundingBox);
    }
  }, [data, boundingBox, fitTo]);

  // Background drag-to-pan. Node clicks stop propagation so they don't pan.
  const panState = useRef<{ x: number; y: number } | null>(null);
  const [panning, setPanning] = useState(false);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    panState.current = { x: e.clientX, y: e.clientY };
    setPanning(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const last = panState.current;
    if (!last) return;
    panBy(e.clientX - last.x, e.clientY - last.y);
    panState.current = { x: e.clientX, y: e.clientY };
  };
  const endPan = (e: ReactPointerEvent<HTMLDivElement>) => {
    panState.current = null;
    setPanning(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  if (!data) return <CanvasError detail={error} />;

  const groups = data.nodes.filter((n) => n.type === "group");
  const items = data.nodes.filter((n) => n.type !== "group");

  return (
    <div className="glyph-canvas">
      <div
        ref={stageRef}
        className="glyph-canvas-stage"
        data-panning={panning || undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
      >
        <div
          className="glyph-canvas-world"
          style={{
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          }}
        >
          {groups.map((node) => (
            <div
              key={node.id}
              className="glyph-canvas-group"
              style={{
                left: node.x,
                top: node.y,
                width: node.width,
                height: node.height,
                borderColor: canvasColorToCss(node.color),
              }}
            >
              <CanvasNodeView node={node} />
            </div>
          ))}

          <CanvasEdges nodes={data.nodes} edges={data.edges} />

          {items.map((node) => (
            <div
              key={node.id}
              className="glyph-canvas-node"
              data-type={node.type}
              style={{
                left: node.x,
                top: node.y,
                width: node.width,
                height: node.height,
                borderColor: canvasColorToCss(node.color),
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="glyph-canvas-node-content">
                <CanvasNodeView
                  node={node}
                  onTaskToggle={
                    node.type === "text"
                      ? (line) =>
                          onChange(
                            serializeCanvas(
                              updateTextNode(data, node.id, toggleTaskAtLine(node.text, line)),
                            ),
                            content,
                          )
                      : undefined
                  }
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <CanvasToolbar
        zoom={viewport.zoom}
        onZoomIn={() => zoomBy(1.2)}
        onZoomOut={() => zoomBy(1 / 1.2)}
        onFit={() => fitTo(boundingBox)}
      />
    </div>
  );
}
