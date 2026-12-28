// Editable surfaces keep the WebView's native menu so Cut / Copy / Paste and
// spell-check suggestions stay available; our themed menus don't edit text.
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest("input, textarea, [contenteditable=''], [contenteditable='true']") !== null;
}

/** Whether `target` is a field of text, whose undo is its own. The checkbox of
 *  a task is a field too, but its undo is the document's. */
export function isTextField(target: EventTarget | null): boolean {
  if (!isEditableTarget(target)) return false;
  return !(target as Element).matches("input[type='checkbox'], input[type='radio']");
}
