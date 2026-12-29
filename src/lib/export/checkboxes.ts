const CHECKBOX = "input[type=checkbox]";

/**
 * Copy live checkbox state onto a copy's attributes, and disable the copies.
 * React drives the `checked` DOM property, but serialization reads the
 * attribute, which goes stale after the first toggle. An exported page cannot
 * write a toggle back to the file, so an editable-looking box would lie.
 */
export function syncCheckboxes(live: Element, copy: Element): void {
  const copies = copy.querySelectorAll<HTMLInputElement>(CHECKBOX);
  live.querySelectorAll<HTMLInputElement>(CHECKBOX).forEach((box, i) => {
    copies[i].toggleAttribute("checked", box.checked);
    copies[i].setAttribute("disabled", "");
  });
}

/** A checkbox as text, for a format with no widget and no glyph for one, or
 *  null when the element is not a checkbox. */
export function checkboxText(el: Element): string | null {
  if (!el.matches(CHECKBOX)) return null;
  return el.hasAttribute("checked") ? "[x]" : "[ ]";
}

export function markCheckboxes(root: Element): void {
  for (const box of root.querySelectorAll(CHECKBOX)) box.replaceWith(checkboxText(box) ?? "");
}
