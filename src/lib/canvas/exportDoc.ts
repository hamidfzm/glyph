// The page a canvas exports as. HTML keeps the board's layout, a sized
// container with the world inside, which the app stylesheet renders 1:1. DOCX
// and EPUB are documents, not boards, so there the cards follow one another:
// group labels as headings, card markdown as rendered, links and files as
// paragraphs. (PDF is spatial too; see exportModel.ts.)

import type { DocumentViewPageFormat, DocumentViewSnapshot } from "@/lib/plugins/types";
import { BOARD_PADDING, type Board, type BoardBox, readBoard } from "./boardDom";

export function canvasPage(
  view: DocumentViewSnapshot,
  format: DocumentViewPageFormat,
): HTMLElement | null {
  const board = readBoard(view);
  if (!board) return null;
  return format === "html" ? spatialPage(board) : flowingPage(board);
}

function spatialPage({ world, minX, minY, width, height }: Board): HTMLElement {
  for (const el of world.querySelectorAll("[data-selected]")) {
    el.removeAttribute("data-selected");
  }
  world.style.transform = "none";
  world.style.left = `${BOARD_PADDING - minX}px`;
  world.style.top = `${BOARD_PADDING - minY}px`;
  // Cards scroll on the live board, but a static page should clip without
  // drawing scrollbars.
  for (const el of world.querySelectorAll<HTMLElement>(".glyph-canvas-node-content")) {
    el.style.overflow = "hidden";
  }

  const container = document.createElement("div");
  container.className = "glyph-canvas-export";
  container.style.position = "relative";
  container.style.overflow = "hidden";
  container.style.width = `${width}px`;
  container.style.height = `${height}px`;
  container.style.backgroundColor = "var(--color-surface)";
  container.append(world);
  return container;
}

function wrap(tag: string, ...children: (Node | string)[]): HTMLElement {
  const el = document.createElement(tag);
  el.append(...children);
  return el;
}

function flowingCard({ copy }: BoardBox): HTMLElement | null {
  const groupLabel = copy.querySelector(".glyph-canvas-node-group-label")?.textContent?.trim();
  if (groupLabel) return wrap("h2", groupLabel);
  const text = copy.querySelector(".glyph-canvas-node-text");
  if (text) return wrap("section", ...text.childNodes);
  const url = copy.querySelector(".glyph-canvas-node-link")?.getAttribute("title");
  if (url) {
    const link = wrap("a", url);
    link.setAttribute("href", url);
    return wrap("p", link);
  }
  const image = copy.querySelector("img.glyph-canvas-node-image");
  if (image) return wrap("p", image);
  const file = copy.querySelector(".glyph-canvas-node-file")?.getAttribute("title");
  return file ? wrap("p", file) : null;
}

function flowingPage({ boxes }: Board): HTMLElement | null {
  const cards = boxes.map(flowingCard).filter((card) => card !== null);
  if (cards.length === 0) return null;
  const page = document.createElement("div");
  page.className = "markdown-body";
  cards.forEach((card, i) => {
    if (i > 0) page.append(document.createElement("hr"));
    page.append(card);
  });
  return page;
}
