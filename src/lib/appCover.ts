import { isTextField } from "./editableTarget";

/**
 * The dialogs open over the app, counted by layer: Settings, and what stacks
 * above it (prompts, plugin overlays, the image viewer). They report themselves
 * because a document's HTML can carry any mark the page could be searched for.
 */
const covers = { settings: 0, above: 0 };

/** Reports a dialog as open. Returns the function that reports it closed. */
export function coverApp(layer: keyof typeof covers): () => void {
  covers[layer] += 1;
  return () => {
    covers[layer] -= 1;
  };
}

/** Whether what opens in Settings' place would be hidden and still take the keyboard. */
export function isSettingsCovered(): boolean {
  return covers.above > 0;
}

/** The same for the palette and the workspace search, which Settings covers too. */
export function isAppCovered(): boolean {
  return covers.settings > 0 || isSettingsCovered();
}

// A page has one undo history, so Ctrl+Z in a dialog or a text field goes on to
// what was typed elsewhere: in the document, which Auto Save then writes, or in
// a lower dialog. It reaches only the dialog, popup or field that has focus.
window.addEventListener(
  "beforeinput",
  (e) => {
    if (!e.inputType.startsWith("history")) return;
    if (!isAppCovered() && !isTextField(document.activeElement)) return;
    const target = e.target as Element;
    const surface = target.closest('[aria-modal="true"]') ?? target;
    if (surface.contains(document.activeElement)) return;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);
