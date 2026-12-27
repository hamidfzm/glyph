// What both canvas exports read off the drawn board.

import type { DocumentViewSnapshot } from "@/lib/plugins/types";

export const BOARD_PADDING = 48;

const BOX = ".glyph-canvas-node, .glyph-canvas-group";
const EDITOR_CHROME =
  ".glyph-canvas-connector, .glyph-canvas-resize, .glyph-canvas-node-editor, .glyph-canvas-edge-label-editor, .glyph-canvas-edge-hit, .glyph-canvas-temp-edge";

export interface BoardBox {
  /** The card on screen, for its geometry and resolved styles. */
  live: HTMLElement;
  /** Its copy, for its content. */
  copy: HTMLElement;
}

export interface Board {
  /** The copy of the element the cards and edges are drawn in, without editor chrome. */
  world: HTMLElement;
  /** Every card and group, in board order. */
  boxes: BoardBox[];
  minX: number;
  minY: number;
  width: number;
  height: number;
}

/** Measure the board on screen; null when it has no cards. */
export function readBoard({ live, copy }: DocumentViewSnapshot): Board | null {
  const world = copy.querySelector<HTMLElement>(".glyph-canvas-world");
  if (!world) return null;
  const copies = copy.querySelectorAll<HTMLElement>(BOX);
  const boxes = Array.from(live.querySelectorAll<HTMLElement>(BOX), (el, i) => ({
    live: el,
    copy: copies[i],
  }));
  if (boxes.length === 0) return null;
  for (const el of world.querySelectorAll(EDITOR_CHROME)) el.remove();
  const minX = Math.min(...boxes.map(({ live: el }) => el.offsetLeft));
  const minY = Math.min(...boxes.map(({ live: el }) => el.offsetTop));
  const maxX = Math.max(...boxes.map(({ live: el }) => el.offsetLeft + el.offsetWidth));
  const maxY = Math.max(...boxes.map(({ live: el }) => el.offsetTop + el.offsetHeight));
  return {
    world,
    boxes,
    minX,
    minY,
    width: maxX - minX + BOARD_PADDING * 2,
    height: maxY - minY + BOARD_PADDING * 2,
  };
}
