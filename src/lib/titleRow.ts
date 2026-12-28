/** The height of the window's title bar, from the stylesheet that sets it; 0
 *  where there is none. */
export function titleRowHeight(): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--glyph-title-row");
  return Number.parseFloat(value) || 0;
}
