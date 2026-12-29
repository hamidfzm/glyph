/** The side a table cell's text is on, from its style or `align`; undefined for the default. */
export function cellAlignment(cell: Element): "left" | "center" | "right" | undefined {
  const value = (cell as HTMLElement).style.textAlign || cell.getAttribute("align");
  const side = value?.toLowerCase();
  return side === "left" || side === "center" || side === "right" ? side : undefined;
}
