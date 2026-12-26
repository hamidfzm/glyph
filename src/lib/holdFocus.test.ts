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
