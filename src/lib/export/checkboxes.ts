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

function dropLeadingSpace(el: Element): void {
  while (el.firstChild?.nodeType === 3 && !el.firstChild.textContent!.trim()) {
    el.firstChild.remove();
  }
}

/**
 * Take the checkbox a task starts with out of `li`, and say whether it was
 * checked: null for an item that is no task. Either way the item then starts on
 * its text, without the line break a loose list's markup puts ahead of it.
 */
export function takeTaskBox(li: Element): boolean | null {
  dropLeadingSpace(li);
  const line = li.firstChild?.nodeName === "P" ? (li.firstChild as Element) : li;
  dropLeadingSpace(line);
  const box = line.firstChild as Element | null;
  if (box?.nodeType !== 1 || !box.matches(CHECKBOX)) return null;
  const label = box.nextSibling;
  if (label?.nodeType === 3) (label as Text).data = (label as Text).data.trimStart();
  box.remove();
  return box.hasAttribute("checked");
}
