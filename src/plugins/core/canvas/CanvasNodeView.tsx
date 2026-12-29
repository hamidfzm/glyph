import { CanvasFileNode } from "./CanvasFileNode";
import { CanvasLinkNode } from "./CanvasLinkNode";
import { CanvasTextNode } from "./CanvasTextNode";
import { canvasColorToCss } from "./color";
import type { CanvasNode } from "./types";

interface CanvasNodeViewProps {
  node: CanvasNode;
  /**
   * When false (the editor), link/file cards render inert: clicking selects
   * and drags the card instead of opening the URL or embedded file.
   * Defaults to true (the read-only viewer).
   */
  interactive?: boolean;
  /** Toggle a task-list checkbox at a 1-based line within this card's text. */
  onTaskToggle?: (line: number) => void;
}

// Renders the inner content of a single canvas node by type. Positioning,
// borders, and selection chrome are applied by the parent layer; this component
// owns only what goes *inside* the card.
export function CanvasNodeView({ node, interactive = true, onTaskToggle }: CanvasNodeViewProps) {
  switch (node.type) {
    case "text":
      return <CanvasTextNode text={node.text} onTaskToggle={onTaskToggle} />;
    case "link":
      return <CanvasLinkNode url={node.url} interactive={interactive} />;
    case "file":
      return <CanvasFileNode file={node.file} interactive={interactive} />;
    case "group": {
      const accent = canvasColorToCss(node.color);
      return (
        <div
          className="glyph-canvas-node-group-label"
          style={accent ? { color: accent } : undefined}
        >
          {node.label}
        </div>
      );
    }
  }
}
