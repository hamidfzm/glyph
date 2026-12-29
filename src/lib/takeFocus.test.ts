import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { moveFocus, takeFocus } from "./takeFocus";

const make = (tag: string, parent: HTMLElement = document.body) =>
  parent.appendChild(document.createElement(tag));

afterEach(() => {
  document.body.innerHTML = "";
  getSelection()?.removeAllRanges();
});

/** An editor with the caret in it, focused or not. */
function editorWithCaret() {
  const editor = make("div");
  editor.setAttribute("contenteditable", "true");
  editor.tabIndex = 0;
  const line = make("p", editor);
  line.textContent = "text";
  editor.focus();
  getSelection()?.collapse(line.firstChild, 2);
  return editor;
}

describe("moveFocus", () => {
  // happy-dom types nothing at a caret, so the caret itself is checked here;
  // src/test/e2e/dialogEditing.spec.ts types in WebKit.
  it.each([
    ["the editor has focus", (editor: HTMLElement) => editor.focus()],
    ["a clicked button left focus on <body>", (editor: HTMLElement) => editor.blur()],
  ])("takes the caret out of an editor, where WebKit goes on typing, when %s", (_when, act) => {
    act(editorWithCaret());
    expect(getSelection()?.rangeCount).toBe(1);
    const button = make("button");
    moveFocus(button);
    expect(button).toHaveFocus();
    expect(getSelection()?.rangeCount).toBe(0);
  });

  it("takes out a caret that sits on the editor itself", () => {
    const editor = editorWithCaret();
    getSelection()?.collapse(editor, 0);
    moveFocus(make("button"));
    expect(getSelection()?.rangeCount).toBe(0);
  });

  it("keeps text selected in a page that is only read", () => {
    const page = make("p");
    page.textContent = "text";
    getSelection()?.selectAllChildren(page);
    moveFocus(make("button"));
    expect(getSelection()?.toString()).toBe("text");
  });
});

describe("takeFocus", () => {
  function openDialog() {
    const outside = make("button");
    outside.focus();
    const dialog = make("div");
    dialog.setAttribute("aria-modal", "true");
    const target = make("button", dialog);
    return { outside, dialog, target, giveBack: takeFocus(target) };
  }

  it("hands focus back from anywhere in the dialog", () => {
    const { outside, dialog, target, giveBack } = openDialog();
    expect(target).toHaveFocus();
    make("input", dialog).focus();
    giveBack();
    expect(outside).toHaveFocus();
  });

  it("hands focus back once the dialog is gone", () => {
    const { outside, dialog, giveBack } = openDialog();
    dialog.remove();
    giveBack();
    expect(outside).toHaveFocus();
  });

  it("hands focus back to the editor the caret was in when nothing had focus", () => {
    const editor = editorWithCaret();
    editor.blur();
    const giveBack = takeFocus(make("button"));
    (document.activeElement as HTMLElement).blur();
    giveBack();
    expect(editor).toHaveFocus();
  });

  it("leaves the caret where it is when there is nothing to focus", () => {
    const editor = editorWithCaret();
    takeFocus(null)();
    expect(editor).toHaveFocus();
    expect(getSelection()?.rangeCount).toBe(1);
  });

  it("keeps the key that closed the dialog, still held, from what gets the focus back", () => {
    const { outside, giveBack } = openDialog();
    giveBack();
    expect(fireEvent.keyDown(outside, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(outside, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(outside, { key: "Enter", repeat: true })).toBe(true);
  });

  it("leaves focus with what a command opened meanwhile", () => {
    const { giveBack } = openDialog();
    const opened = make("input");
    opened.focus();
    giveBack();
    expect(opened).toHaveFocus();
  });
});
