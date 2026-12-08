import type { MouseEvent } from "react";
import { isRtl } from "./locales";

export interface ContextMenuPoint {
  x: number;
  y: number;
  /** The menu's right edge goes at `x` instead of its left. */
  alignRight?: boolean;
}

/** Where a context menu opens: at the pointer, or below the element the Menu key was pressed on. */
export function contextMenuPoint(e: MouseEvent): ContextMenuPoint {
  const alignRight = isRtl();
  // The Menu key has no pointer position: WebKit reports 0,0, and Chromium the
  // middle of the element with no button. A long press has no button either.
  const { pointerType } = e.nativeEvent as PointerEvent;
  const longPress = pointerType === "touch" || pointerType === "pen";
  const chromiumKey = e.button === -1 && !longPress;
  const webKitKey = e.clientX === 0 && e.clientY === 0;
  if (!chromiumKey && !webKitKey) return { x: e.clientX, y: e.clientY, alignRight };
  const rect = e.currentTarget.getBoundingClientRect();
  return { x: alignRight ? rect.right : rect.left, y: rect.bottom, alignRight };
}
