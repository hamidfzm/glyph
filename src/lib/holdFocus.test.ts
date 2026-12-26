import { expect, it } from "vitest";
import { holdFocus } from "./holdFocus";

it("gives the selection back once, so that a later one stands", () => {
  document.body.innerHTML = "<p>First</p><p>Second</p>";
  const [first, second] = document.querySelectorAll("p");
  const selection = document.getSelection() as Selection;
  selection.selectAllChildren(first);

  const { restoreFocus } = holdFocus();
  selection.removeAllRanges();
  restoreFocus();
  expect(selection.toString()).toBe("First");

  selection.selectAllChildren(second);
  restoreFocus();
  expect(selection.toString()).toBe("Second");
});

it("leaves the editor scrolled where it was", () => {
  document.body.innerHTML = '<div class="cm-scroller"><div tabindex="0"></div></div>';
  const scroller = document.body.firstElementChild as HTMLElement;
  const editor = scroller.firstElementChild as HTMLElement;
  editor.focus();
  scroller.scrollTop = 1000;

  const { restoreFocus } = holdFocus();
  // As WebKitGTK does for a selection longer than the window.
  editor.addEventListener("focus", () => {
    scroller.scrollTop = 200;
  });
  restoreFocus();
  expect(editor).toHaveFocus();
  expect(scroller.scrollTop).toBe(1000);
});
