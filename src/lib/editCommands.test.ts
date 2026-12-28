import { EditorView } from "@codemirror/view";
import { getCM, vim } from "@replit/codemirror-vim";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountDocumentBody } from "@/test/mountDocumentBody";
import { runEditCommand } from "./editCommands";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  readText: vi.fn(),
  writeText: vi.fn(() => Promise.resolve()),
}));

// jsdom has neither.
class FakeDataTransfer {
  private data = new Map<string, string>();
  clearData = () => this.data.clear();
  setData = (type: string, value: string) => void this.data.set(type, value);
  getData = (type: string) => this.data.get(type) ?? "";
}
class FakeClipboardEvent extends Event {
  clipboardData: DataTransfer;
  constructor(type: string, init: ClipboardEventInit) {
    super(type, init);
    this.clipboardData = init.clipboardData as DataTransfer;
  }
}

const execCommand = vi.fn(() => true);

function mountInput(): HTMLInputElement {
  const input = document.createElement("input");
  document.body.append(input);
  return input;
}

describe("runEditCommand", () => {
  beforeEach(() => {
    vi.stubGlobal("DataTransfer", FakeDataTransfer);
    vi.stubGlobal("ClipboardEvent", FakeClipboardEvent);
    Object.assign(document, { execCommand });
    execCommand.mockClear();
    vi.mocked(writeText).mockClear();
    vi.mocked(readText).mockReset().mockResolvedValue("pasted");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it.each(["cut", "copy"] as const)("leaves %s to the browser", (command) => {
    runEditCommand(command, mountInput());
    expect(execCommand).toHaveBeenCalledExactlyOnceWith(command);
  });

  it.each([
    ["copy", { anchor: 4, head: 7 }, "two", "one two\nthree"],
    ["cut", { anchor: 4, head: 7 }, "two", "one \nthree"],
    // With nothing selected the editor takes the line.
    ["copy", { anchor: 4 }, "one two", "one two\nthree"],
  ] as const)("has the editor %s at %o", async (command, selection, copied, left) => {
    const view = new EditorView({ doc: "one two\nthree", selection, parent: document.body });
    // WebKitGTK leaves the page without it once the menu has had the focus.
    document.getSelection()?.removeAllRanges();

    runEditCommand(command, view.contentDOM);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(copied));
    expect(view.state.doc.toString()).toBe(left);
    expect(execCommand).not.toHaveBeenCalled();
    view.destroy();
  });

  it("leaves the clipboard alone when the editor has gone by the time it is asked", async () => {
    const view = new EditorView({ doc: "one two", selection: { anchor: 0, head: 3 } });
    document.body.append(view.dom);
    const asked = vi.fn();
    view.contentDOM.addEventListener("copy", asked);

    runEditCommand("copy", view.contentDOM);
    view.destroy();
    await vi.waitFor(() => expect(asked).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve));
    expect(writeText).not.toHaveBeenCalled();
  });

  it("pastes text into a plain field", async () => {
    runEditCommand("paste", mountInput());
    await vi.waitFor(() =>
      expect(execCommand).toHaveBeenCalledExactlyOnceWith("insertText", false, "pasted"),
    );
  });

  it("hands the editor a paste of its own, and inserts nothing twice", async () => {
    const editor = mountInput();
    let received = "";
    editor.addEventListener("paste", (e) => {
      received = (e as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
      e.preventDefault();
    });
    runEditCommand("paste", editor);
    await vi.waitFor(() => expect(received).toBe("pasted"));
    expect(execCommand).not.toHaveBeenCalled();
  });

  it("pastes nothing outside a field, or from a clipboard it cannot read", async () => {
    runEditCommand("paste", document.body);
    vi.mocked(readText).mockRejectedValue(new Error("no text"));
    runEditCommand("paste", mountInput());
    await new Promise((resolve) => setTimeout(resolve));
    expect(execCommand).not.toHaveBeenCalled();
  });

  it("selects a field's text, or the whole document from anywhere else", () => {
    const body = mountDocumentBody("<p>one</p><p>two</p>");
    runEditCommand("selectAll", mountInput());
    expect(execCommand).toHaveBeenCalledExactlyOnceWith("selectAll");

    runEditCommand("selectAll", document.body);
    expect(window.getSelection()?.containsNode(body.lastElementChild as Node, true)).toBe(true);
  });

  it("selects nothing where no document is open", async () => {
    document.body.innerHTML = "<button>Open a file</button>";
    document.getSelection()?.removeAllRanges();
    runEditCommand("selectAll", document.body.firstElementChild as HTMLElement);
    await new Promise((resolve) => setTimeout(resolve));
    expect(execCommand).not.toHaveBeenCalled();
    expect(document.getSelection()?.toString()).toBe("");
  });

  // Its Ctrl+A adds one to the number under the cursor.
  it("selects the editor's whole document, and changes nothing under Vim", async () => {
    const doc = "7\n".repeat(300);
    const view = new EditorView({ doc, extensions: [vim()], parent: document.body });
    expect(getCM(view)?.state.vim?.insertMode).toBe(false);

    runEditCommand("selectAll", view.contentDOM);
    await vi.waitFor(() => expect(view.state.selection.main.to).toBe(doc.length));
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.doc.toString()).toBe(doc);
    expect(execCommand).not.toHaveBeenCalled();
    view.destroy();
  });

  it("selects the editor's document when focus is on a button beside it", async () => {
    document.body.innerHTML = '<div class="document-column"><button>Edit mode</button></div>';
    const column = document.body.firstElementChild as HTMLElement;
    const view = new EditorView({ doc: "one\ntwo", parent: column });

    runEditCommand("selectAll", column.firstElementChild as HTMLElement);
    await vi.waitFor(() => expect(view.state.selection.main.to).toBe(7));
    expect(view.hasFocus).toBe(true);
    view.destroy();
  });
});
