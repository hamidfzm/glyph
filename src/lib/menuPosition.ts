import type { ContextMenuPoint } from "./contextMenuPoint";

interface Size {
  width: number;
  height: number;
}

interface MenuPosition {
  x: number;
  y: number;
}

const VIEWPORT_MARGIN = 4;
/** What a panel's border and padding put above its first row. */
const PANEL_INSET = 5;

function clamp(value: number, size: number, viewport: number): number {
  return Math.max(VIEWPORT_MARGIN, Math.min(value, viewport - size - VIEWPORT_MARGIN));
}

/** Where a menu opened at a point goes so that all of it stays on screen. */
export function menuPosition(point: ContextMenuPoint, menu: Size, viewport: Size): MenuPosition {
  const x = point.alignRight ? point.x - menu.width : point.x;
  return {
    x: clamp(x, menu.width, viewport.width),
    y: clamp(point.y, menu.height, viewport.height),
  };
}

/** Where a submenu goes: beside its row, on the reading direction's far side
 *  while that has room and on the other one otherwise. */
export function submenuPosition(
  row: Pick<DOMRect, "left" | "right" | "top">,
  menu: Size,
  viewport: Size,
  rtl: boolean,
): MenuPosition {
  const right = row.right + VIEWPORT_MARGIN;
  const left = row.left - VIEWPORT_MARGIN - menu.width;
  const fitsRight = right + menu.width <= viewport.width - VIEWPORT_MARGIN;
  const fitsLeft = left >= VIEWPORT_MARGIN;
  const onRight = rtl ? !fitsLeft && fitsRight : fitsRight || !fitsLeft;
  return {
    x: clamp(onRight ? right : left, menu.width, viewport.width),
    y: clamp(row.top - PANEL_INSET, menu.height, viewport.height),
  };
}
