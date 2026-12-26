import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { selectAllContent } from "@/lib/contextMenuItems";
import { documentBody } from "@/lib/documentBody";

export type EditCommand = "cut" | "copy" | "paste" | "selectAll";

function isEditable(target: HTMLElement): boolean {
  return target.matches("input, textarea") || target.isContentEditable;
}

/** Focus the editor, which also shows the browser what is selected in it. */
async function focusEditor(content: Element) {
  const { EditorView } = await import("@codemirror/view");
  const view = EditorView.findFromDOM(content as HTMLElement);
  view?.focus();
  return view;
}

async function selectAll(target: HTMLElement): Promise<void> {
  // In the editor, through its own state: the browser knows only the lines in
  // view, and the shortcut means something else to Vim.
  const editor = target.closest(".cm-content");
  if (!editor && isEditable(target)) {
    document.execCommand("selectAll");
    return;
  }
  const body = documentBody();
  if (!editor && body) {
    selectAllContent(body);
    return;
  }
  // With focus elsewhere, such as on the button that switched to Edit, the
  // editor is the document, and takes focus for what is done with the text.
  const content = editor ?? document.querySelector<HTMLElement>(".document-column .cm-content");
  if (!content) return;
  const view = await focusEditor(content);
  view?.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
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

async function cutOrCopy(command: "cut" | "copy", target: HTMLElement): Promise<void> {
  const editor = target.closest(".cm-content");
  if (!editor) {
    document.execCommand(command);
    return;
  }
  // WebKitGTK drops the editor's selection once the menu takes the focus, and
  // refuses the command for a mere caret, where the editor takes the line. Ask
  // the editor itself, and put what it hands over on the clipboard.
  await focusEditor(editor);
  const clipboardData = new DataTransfer();
  const init = { clipboardData, bubbles: true, cancelable: true };
  if (editor.dispatchEvent(new ClipboardEvent(command, init))) return;
  await writeText(clipboardData.getData("text/plain")).catch(() => undefined);
}

/** Run an Edit menu command on `target`, which has focus. */
export function runEditCommand(command: EditCommand, target: HTMLElement): void {
  if (command === "paste") void paste(target);
  else if (command === "selectAll") void selectAll(target);
  else void cutOrCopy(command, target);
}
