import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { selectAllContent } from "@/lib/contextMenuItems";
import { documentBody } from "@/lib/documentBody";

export type EditCommand = "cut" | "copy" | "paste" | "selectAll";

function isEditable(target: HTMLElement): boolean {
  return target.matches("input, textarea") || target.isContentEditable;
}

async function selectAll(target: HTMLElement): Promise<void> {
  // Through the editor's own state: the browser knows only the lines in view,
  // and the shortcut means something else to Vim.
  if (target.closest(".cm-content")) {
    const { EditorView } = await import("@codemirror/view");
    const view = EditorView.findFromDOM(target);
    view?.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
    return;
  }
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
  // The editor takes it, which keeps its own undo history.
  if (!target.dispatchEvent(new ClipboardEvent("paste", init))) return;
  if (isEditable(target)) document.execCommand("insertText", false, text);
}

/** Run an Edit menu command on `target`, which has focus. */
export function runEditCommand(command: EditCommand, target: HTMLElement): void {
  if (command === "paste") void paste(target);
  else if (command === "selectAll") void selectAll(target);
  else document.execCommand(command);
}
