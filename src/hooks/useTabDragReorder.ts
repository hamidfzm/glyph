import { useRef, useState } from "react";
import { type DragSourceHandlers, usePointerDrag } from "./usePointerDrag";

/** Insertion marker while a tab drag is in progress: the hovered tab's index
 *  and which edge of it the dragged tab would land on. */
export interface TabDropIndicator {
  index: number;
  edge: "before" | "after";
}

interface TabDragPayload {
  id: string;
  index: number;
  label: string;
}

interface UseTabDragReorder {
  indicator: TabDropIndicator | null;
  handlersFor: (id: string, index: number, label: string) => DragSourceHandlers;
}

const EDGE = 32;
const EDGE_STEP = 16;
/** Least time (ms) between two steps, so a moving pointer scrolls hardly faster
 *  than a still one, which steps by the drag's own 50 ms timer. */
const EDGE_STEP_MS = 40;

/** Which way to scroll for the tabs beyond the end of the strip that `x` is near. */
function edgeStep(strip: Element, x: number): number {
  const { left, right } = strip.getBoundingClientRect();
  if (x < left + EDGE) return -EDGE_STEP;
  return x > right - EDGE ? EDGE_STEP : 0;
}

function indicatorFor(tab: TabDragPayload, hovered: number | null): TabDropIndicator | null {
  if (hovered === null || hovered === tab.index) return null;
  return { index: hovered, edge: hovered > tab.index ? "after" : "before" };
}

// Reordering for the tab strip, on the shared pointer drag core (see
// usePointerDrag for why HTML5 drag events cannot be used). Dropping on a tab
// moves the dragged tab to that tab's index through `onMove(id, toIndex)`
// (splice semantics), so the edge the indicator shows follows the drag
// direction: dragging right lands after the hovered tab, dragging left lands
// before it.
export function useTabDragReorder(
  onMove: (id: string, toIndex: number) => void,
): UseTabDragReorder {
  const [indicator, setIndicator] = useState<TabDropIndicator | null>(null);
  const lastStep = useRef(-EDGE_STEP_MS);

  const { pressHandlersFor } = usePointerDrag<TabDragPayload, number>({
    ghostLabel: (tab) => tab.label,
    onDragMove: (tab, x, y) => {
      const hit = document.elementFromPoint(x, y);
      // The strip, not a tab: a gap between two can come to rest here.
      const strip = hit?.closest(".tab-bar-scroll");
      const step = strip ? edgeStep(strip, x) : 0;
      if (strip && step !== 0 && performance.now() - lastStep.current >= EDGE_STEP_MS) {
        strip.scrollLeft += step;
        lastStep.current = performance.now();
      }
      // A hit inside a tab, like its close button, resolves to it.
      const hovered = hit?.closest<HTMLElement>("[data-tab-index]");
      const next = indicatorFor(tab, hovered ? Number(hovered.dataset.tabIndex) : null);
      // pointermove fires continuously; keep the same object while the target
      // is unchanged so React can bail out of re-rendering.
      setIndicator((prev) => {
        const unchanged = prev?.index === next?.index && prev?.edge === next?.edge;
        return unchanged ? prev : next;
      });
      return next?.index ?? null;
    },
    onDrop: (tab, index) => onMove(tab.id, index),
    onReset: () => setIndicator(null),
  });

  return {
    indicator,
    handlersFor: (id, index, label) => pressHandlersFor({ id, index, label }),
  };
}
