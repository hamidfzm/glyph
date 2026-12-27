// The board a canvas exports to PDF as, with every CSS variable and class
// resolved to concrete values: the PDF redraws it with vector primitives and
// cannot load the app stylesheet the way the HTML export does.

import type { DocumentViewSnapshot, ExportedBoard, ExportedBox } from "@/lib/plugins/types";
import { BOARD_PADDING, readBoard } from "./boardDom";
import { basename } from "./filePaths";

const FALLBACKS = {
  stroke: "#8e8e93",
  labelFill: "#636366",
  border: "rgb(200, 200, 205)",
};

// The converted card text renders in document colours (dark on light), so
// backgrounds must stay light even when the app itself is in dark mode.
const CARD_BG = "#ffffff";
const GROUP_BG = "#f2f2f4";

function resolved(value: string | undefined, fallback: string): string {
  return value && value !== "none" && value !== "" ? value : fallback;
}

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Re-emit the live edges svg with all styling baked into attributes. The
 * paths stay in world coordinates; the viewBox shifts them into the export
 * frame, so no coordinate rewriting is needed.
 */
function bakeEdgesSvg(live: HTMLElement, viewBox: string, w: number, h: number): string {
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${w}" height="${h}">`,
  ];
  const svg = live.querySelector(".glyph-canvas-edges");
  for (const path of svg?.querySelectorAll("path:not(.glyph-canvas-edge-hit)") ?? []) {
    const cs = getComputedStyle(path);
    const stroke = resolved(cs.stroke, FALLBACKS.stroke);
    const width = resolved(cs.strokeWidth, "2").replace("px", "");
    /* v8 ignore start -- defensive: every rendered edge path carries a d attribute */
    const d = path.getAttribute("d") ?? "";
    /* v8 ignore stop */
    parts.push(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`);
  }
  for (const poly of svg?.querySelectorAll("polygon") ?? []) {
    const fill = resolved(getComputedStyle(poly).fill, FALLBACKS.stroke);
    /* v8 ignore start -- defensive: every rendered arrowhead carries its points */
    const points = poly.getAttribute("points") ?? "";
    /* v8 ignore stop */
    parts.push(`<polygon points="${points}" fill="${fill}"/>`);
  }
  for (const text of svg?.querySelectorAll("text") ?? []) {
    const cs = getComputedStyle(text);
    const fill = resolved(cs.fill, FALLBACKS.labelFill);
    const size = resolved(cs.fontSize, "12px").replace("px", "");
    /* v8 ignore start -- defensive: a connected element's textContent is never null */
    const label = escapeXml(text.textContent ?? "");
    /* v8 ignore stop */
    parts.push(
      `<text x="${text.getAttribute("x") ?? "0"}" y="${text.getAttribute("y") ?? "0"}" ` +
        `text-anchor="middle" dominant-baseline="central" font-size="${size}" fill="${fill}">` +
        `${label}</text>`,
    );
  }
  parts.push("</svg>");
  return parts.join("");
}

function cardContent(card: Element): HTMLElement | undefined {
  const text = card.querySelector<HTMLElement>(".glyph-canvas-node-text");
  if (text) return text;
  const content = document.createElement("div");
  const url = card.querySelector(".glyph-canvas-node-link")?.getAttribute("title");
  const file = card.querySelector(".glyph-canvas-node-file")?.getAttribute("title");
  if (url) {
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.append(url);
    content.append(link);
  } else if (file) {
    const name = document.createElement("em");
    name.append(basename(file));
    content.append(name);
  } else {
    return undefined;
  }
  return content;
}

export function canvasBoard(view: DocumentViewSnapshot): ExportedBoard | null {
  const board = readBoard(view);
  if (!board) return null;

  const originX = board.minX - BOARD_PADDING;
  const originY = board.minY - BOARD_PADDING;
  const boxes = board.boxes.map(({ live, copy }): ExportedBox => {
    const isGroup = live.classList.contains("glyph-canvas-group");
    const label = copy.querySelector(".glyph-canvas-node-group-label")?.textContent?.trim();
    return {
      kind: isGroup ? "group" : "card",
      x: live.offsetLeft - originX,
      y: live.offsetTop - originY,
      width: live.offsetWidth,
      height: live.offsetHeight,
      borderColor: resolved(getComputedStyle(live).borderTopColor, FALLBACKS.border),
      background: isGroup ? GROUP_BG : CARD_BG,
      label: label || undefined,
      content: cardContent(copy),
    };
  });

  const { width, height } = board;
  const viewBox = `${originX} ${originY} ${width} ${height}`;
  return { width, height, boxes, edges: bakeEdgesSvg(view.live, viewBox, width, height) };
}
