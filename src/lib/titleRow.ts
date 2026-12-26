/** The height of the window's top row, from the stylesheet that sets it. */
export function titleRowHeight(): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--glyph-title-row");
  return Number.parseFloat(value) || 0;
}
