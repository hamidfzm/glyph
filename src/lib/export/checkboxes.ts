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

/** The state of a checkbox as text, for a format with no widget and no glyph for one. */
const mark = (box: Element) => (box.hasAttribute("checked") ? "[x]" : "[ ]");

/** That text, or null when the element is not a checkbox. */
export function checkboxText(el: Element): string | null {
  return el.matches(CHECKBOX) ? mark(el) : null;
}

export function markCheckboxes(root: Element): void {
  for (const box of root.querySelectorAll(CHECKBOX)) box.replaceWith(mark(box));
}

/**
 * Take the checkbox a task's item starts with out of `li`, along with the space
 * around it, and say whether it was checked. Null when the item is no task.
 */
export function takeTaskBox(li: Element): boolean | null {
  const box = li.querySelector(`:scope > ${CHECKBOX}, :scope > p:first-child > ${CHECKBOX}`);
  if (!box) return null;
  const label = box.nextSibling;
  if (label?.nodeType === 3) (label as Text).data = (label as Text).data.trimStart();
  box.remove();
  return box.hasAttribute("checked");
}
