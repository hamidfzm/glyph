// Editable surfaces keep the WebView's native menu so Cut / Copy / Paste and
// spell-check suggestions stay available; our themed menus don't edit text.
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest("input, textarea, [contenteditable=''], [contenteditable='true']") !== null;
}
