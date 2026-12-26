import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { selectAllContent } from "@/lib/contextMenuItems";
import { documentBody } from "@/lib/documentBody";

export type EditCommand = "cut" | "copy" | "paste" | "selectAll";

function isEditable(target: HTMLElement): boolean {
  return target.matches("input, textarea") || target.isContentEditable;
}

/** Offer `target` the event its keyboard shortcut or the browser would have
 *  sent, and report whether it took it. The editor does: it keeps its own
 *  selection and undo history, and draws only the lines in view. */
function isTaken(target: HTMLElement, event: Event): boolean {
  return !target.dispatchEvent(event);
}

function selectAll(target: HTMLElement): void {
  const init = { key: "a", code: "KeyA", ctrlKey: true, bubbles: true, cancelable: true };
  if (isTaken(target, new KeyboardEvent("keydown", init))) return;
  if (isEditable(target)) {
    document.execCommand("selectAll");
    return;
  }
  const body = documentBody();
  if (body) selectAllContent(body);
}

// execCommand("paste") is blocked in the WebView, so the text is read through
// the native clipboard and handed over.
async function paste(target: HTMLElement): Promise<void> {
  const text = await readText().catch(() => "");
  if (!text) return;
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", text);
  const init = { clipboardData, bubbles: true, cancelable: true };
  if (isTaken(target, new ClipboardEvent("paste", init))) return;
  if (isEditable(target)) document.execCommand("insertText", false, text);
}

/** Run an Edit menu command on `target`, which has focus. */
export function runEditCommand(command: EditCommand, target: HTMLElement): void {
  if (command === "paste") void paste(target);
  else if (command === "selectAll") selectAll(target);
  else document.execCommand(command);
}
