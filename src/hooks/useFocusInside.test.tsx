import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useFocusInside } from "./useFocusInside";

function Surface() {
  const ref = useRef<HTMLDivElement>(null);
  useFocusInside(ref);
  return createPortal(
    <div ref={ref} role="dialog" aria-label="Surface" tabIndex={-1}>
      <button type="button">Inside</button>
    </div>,
    document.body,
  );
}

let root: HTMLElement;
beforeEach(() => {
  root = document.body.appendChild(document.createElement("div"));
  root.id = "root";
});
afterEach(() => root.remove());

function App({ open }: { open: boolean }) {
  return (
    <>
      <textarea aria-label="Document" />
      <div role="dialog" aria-modal="true">
        <button type="button">Prompt</button>
      </div>
      {createPortal(<input aria-label="Popup" />, document.body)}
      {open && <Surface />}
    </>
  );
}

const focus = (name: string, role = "button") => {
  const element = screen.getByRole(role, { name });
  act(() => element.focus());
  return element;
};

it("takes the focus back from the app behind it, until it closes", () => {
  const { rerender } = render(<App open />, { container: root });
  focus("Document", "textbox");
  expect(screen.getByRole("dialog", { name: "Surface" })).toHaveFocus();
  rerender(<App open={false} />);
  expect(focus("Document", "textbox")).toHaveFocus();
});

it("leaves the focus on its own controls, in a prompt over it and in a popup", () => {
  render(<App open />, { container: root });
  expect(focus("Inside")).toHaveFocus();
  expect(focus("Prompt")).toHaveFocus();
  expect(focus("Popup", "textbox")).toHaveFocus();
});
