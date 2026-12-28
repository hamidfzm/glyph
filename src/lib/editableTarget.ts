// Editable surfaces keep the WebView's native menu so Cut / Copy / Paste and
// spell-check suggestions stay available; our themed menus don't edit text.
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest("input, textarea, [contenteditable=''], [contenteditable='true']") !== null;
}

/** Whether `target` is a field of text, whose undo is its own. The checkbox of
 *  a task and a canvas's color picker are inputs too, but change the document. */
export function isTextField(target: EventTarget | null): boolean {
  if (!isEditableTarget(target)) return false;
  return !(target as Element).matches(
    "input:is([type='checkbox'], [type='radio'], [type='color'], [type='range'])",
  );
}
