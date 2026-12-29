// Plain-text projection of a canvas: the markdown of every text card plus
// group labels and link URLs, in document order. This feeds the features that
// read the active document's text (AI actions and read aloud), so they work on
// the board's real content instead of raw JSON syntax.

import { tryParseCanvas } from "./parse";
import type { CanvasNode } from "./types";

function nodeText(node: CanvasNode): string {
  switch (node.type) {
    case "text":
      return node.text;
    case "group":
      return node.label ?? "";
    case "link":
      return node.url;
    default:
      return "";
  }
}

export function canvasDisplayText(content: string): string | null {
  const parts = tryParseCanvas(content)
    .data?.nodes.map((node) => nodeText(node).trim())
    .filter(Boolean);
  return parts?.length ? parts.join("\n\n") : null;
}
