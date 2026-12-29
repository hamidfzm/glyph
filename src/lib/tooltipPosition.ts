type Size = Pick<DOMRect, "width" | "height">;

const GAP = 6;
const WINDOW_MARGIN = 6;

/**
 * Where a tooltip of size `tip` goes: centered under its button, over it when
 * there is no room below, and beside a tall strip, which has no useful edge
 * above or below. Always inside the window, and never over the row ending at
 * `rowBottom`, which the button is in.
 */
export function tooltipPosition(
  button: DOMRect,
  tip: Size,
  view: Size,
  rowBottom = 0,
): { left: number; top: number } {
  const within = (at: number, size: number, limit: number) =>
    Math.max(WINDOW_MARGIN, Math.min(at, limit - size - WINDOW_MARGIN));

  if (button.height > button.width * 3) {
    const after = button.right + GAP;
    const fits = after + tip.width <= view.width;
    return {
      left: fits ? after : button.left - GAP - tip.width,
      top: within(button.top + (button.height - tip.height) / 2, tip.height, view.height),
    };
  }

  const below = Math.max(button.bottom, rowBottom) + GAP;
  const fits = below + tip.height <= view.height;
  return {
    left: within(button.left + (button.width - tip.width) / 2, tip.width, view.width),
    top: fits ? below : button.top - GAP - tip.height,
  };
}
