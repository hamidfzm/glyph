import { afterEach, describe, expect, it } from "vitest";
import { moveFocus, takeFocus } from "./takeFocus";

const make = (tag: string, parent: HTMLElement = document.body) =>
  parent.appendChild(document.createElement(tag));

afterEach(() => {
  document.body.innerHTML = "";
  getSelection()?.removeAllRanges();
});

describe("moveFocus", () => {
  // jsdom has no isContentEditable, and types nothing at a caret on its own.
  it("takes the caret out of an editor, where WebKit would go on typing", () => {
    const editor = make("div");
    editor.tabIndex = 0;
    editor.textContent = "text";
    Object.defineProperty(editor, "isContentEditable", { value: true });
    editor.focus();
    getSelection()?.collapse(editor.firstChild, 2);

    const button = make("button");
    moveFocus(button);
    expect(button).toHaveFocus();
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

  it("leaves focus with what a command opened meanwhile", () => {
    const { giveBack } = openDialog();
    const opened = make("input");
    opened.focus();
    giveBack();
    expect(opened).toHaveFocus();
  });
});
