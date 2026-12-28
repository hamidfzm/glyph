import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { coverApp } from "@/lib/appCover";
import { useHeldFocus } from "./useHeldFocus";
import { useModalFocus } from "./useModalFocus";

interface DialogProps {
  open?: boolean;
  /** Stays rendered once closed, as Settings does while it animates out. */
  exits?: boolean;
  name?: string;
  onClose?: () => void;
  children?: ReactNode;
}

function Dialog({
  open = true,
  exits = false,
  name = "Dialog",
  onClose = vi.fn(),
  children,
}: DialogProps) {
  const { ref, onKeyDown } = useModalFocus(open, onClose);
  if (!open && !exits) return null;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      role="dialog"
      aria-modal="true"
      aria-label={name}
    >
      <p>{name} text</p>
      {children}
    </div>
  );
}

/** A prompt, which takes focus and hands it back but has no guard of its own. */
function Prompt() {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => coverApp("above"), []);
  useHeldFocus(true, () => ref.current);
  return (
    <div role="dialog" aria-modal="true">
      <button ref={ref} type="button">
        Save
      </button>
    </div>
  );
}

const SECTIONS = (
  <>
    <button type="button">First</button>
    <button type="button" aria-current="page">
      Current
    </button>
    <input aria-label="Field" />
    <button type="button" disabled>
      Off
    </button>
  </>
);

/** The app: a document that types, and a dialog over it. */
function App({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <>
      <textarea aria-label="Document" />
      {open && children}
    </>
  );
}

/** A dialog that opens another over itself. */
function TwoDialogs({ onCloseLower }: { onCloseLower: () => void }) {
  const [upper, setUpper] = useState(false);
  return (
    <>
      <Dialog name="Lower" onClose={onCloseLower}>
        <button type="button" onClick={() => setUpper(true)}>
          More
        </button>
      </Dialog>
      {upper && <Dialog name="Upper" onClose={() => setUpper(false)} />}
    </>
  );
}

const documentBox = () => screen.getByRole("textbox", { name: "Document" });
const button = (name: string) => screen.getByRole("button", { name });

/** Renders the app with the document focused, then opens the dialog. */
function openOver(children: ReactNode) {
  const view = render(<App open={false}>{children}</App>);
  documentBox().focus();
  view.rerender(<App open>{children}</App>);
  return { ...view, close: () => view.rerender(<App open={false}>{children}</App>) };
}

const onDocumentKey = vi.fn();
document.addEventListener("keydown", onDocumentKey);
afterEach(() => onDocumentKey.mockClear());

describe("useModalFocus", () => {
  it("moves focus to the open section, and back when it closes", () => {
    const { close } = openOver(<Dialog>{SECTIONS}</Dialog>);
    expect(button("Current")).toHaveFocus();
    close();
    expect(documentBox()).toHaveFocus();
  });

  it("focuses the dialog when it has no sections", () => {
    openOver(<Dialog />);
    expect(screen.getByRole("dialog")).toHaveFocus();
  });

  it("does nothing while closed", async () => {
    const user = userEvent.setup();
    openOver(<Dialog open={false} />);
    await user.keyboard("a");
    expect(documentBox()).toHaveValue("a");
  });

  it("hands focus back when it closes by its own `open`", () => {
    const { rerender } = openOver(<Dialog>{SECTIONS}</Dialog>);
    rerender(
      <App open>
        <Dialog open={false} />
      </App>,
    );
    expect(documentBox()).toHaveFocus();
  });

  it("lets go of the keyboard at once while it animates out, and takes it again", () => {
    const dialog = (open: boolean) => (
      <App open>
        <Dialog open={open} exits>
          {SECTIONS}
        </Dialog>
      </App>
    );
    const { rerender } = openOver(<Dialog exits>{SECTIONS}</Dialog>);
    rerender(dialog(false));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(documentBox()).toHaveFocus();
    // False when a listener cancels the key.
    expect(fireEvent.keyDown(documentBox(), { key: "a" })).toBe(true);

    rerender(dialog(true));
    expect(button("Current")).toHaveFocus();
  });

  it("still guards the document while a dialog over it animates out", () => {
    const stack = (upper: boolean) => (
      <App open>
        <Dialog name="Lower">{SECTIONS}</Dialog>
        <Dialog name="Upper" open={upper} exits />
      </App>
    );
    const { rerender } = render(stack(true));
    expect(screen.getByRole("dialog", { name: "Upper" })).toHaveFocus();
    rerender(stack(false));
    act(() => documentBox().focus());
    expect(button("Current")).toHaveFocus();
  });

  it("still guards the document under a preview of a note that passes for a dialog", () => {
    openOver(
      <>
        <Dialog>{SECTIONS}</Dialog>
        <div role="dialog" aria-modal="true" />
      </>,
    );
    expect(button("Current")).toHaveFocus();
    documentBox().focus();
    expect(button("Current")).toHaveFocus();
  });

  it("leaves the keyboard with a prompt it opens under, then takes it, then hands it back", () => {
    const stack = (lower: boolean, upper: boolean) => (
      <>
        <textarea aria-label="Document" />
        {lower && <Dialog name="Lower">{SECTIONS}</Dialog>}
        {upper && <Prompt />}
      </>
    );
    const { rerender } = render(stack(false, false));
    documentBox().focus();
    rerender(stack(false, true));
    rerender(stack(true, true));
    expect(button("Save")).toHaveFocus();

    rerender(stack(true, false));
    expect(button("Current")).toHaveFocus();
    rerender(stack(false, false));
    expect(documentBox()).toHaveFocus();
  });

  it("leaves focus where something outside the dialog put it before it closed", () => {
    const popup = document.body.appendChild(document.createElement("button"));
    const { close } = openOver(<Dialog>{SECTIONS}</Dialog>);
    popup.focus();
    close();
    expect(popup).toHaveFocus();
    popup.remove();
  });

  it("keeps Tab inside, both ways", async () => {
    const user = userEvent.setup();
    openOver(<Dialog>{SECTIONS}</Dialog>);
    await user.tab();
    expect(screen.getByLabelText("Field")).toHaveFocus();
    // The disabled button after the field is no stop.
    await user.tab();
    expect(button("First")).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByLabelText("Field")).toHaveFocus();
  });

  it("passes a control that takes no focus, such as a hidden one", async () => {
    const user = userEvent.setup();
    openOver(<Dialog>{SECTIONS}</Dialog>);
    button("First").focus = () => {};
    act(() => screen.getByLabelText("Field").focus());
    await user.tab();
    expect(button("Current")).toHaveFocus();
  });

  it("goes to the last control on Shift+Tab from the dialog itself", async () => {
    const user = userEvent.setup();
    openOver(<Dialog>{SECTIONS}</Dialog>);
    await user.click(screen.getByText("Dialog text"));
    expect(screen.getByRole("dialog")).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByLabelText("Field")).toHaveFocus();
  });

  it("leaves a Tab that a control used to that control", () => {
    openOver(
      <Dialog>
        <button type="button">Only</button>
        <input aria-label="Indents" onKeyDown={(e) => e.preventDefault()} />
      </Dialog>,
    );
    const field = screen.getByLabelText("Indents");
    field.focus();
    fireEvent.keyDown(field, { key: "Tab" });
    expect(field).toHaveFocus();
  });

  it("keeps the app's document shortcuts from its own keys", () => {
    openOver(<Dialog>{SECTIONS}</Dialog>);
    fireEvent.keyDown(button("Current"), { key: "z", ctrlKey: true });
    expect(onDocumentKey).not.toHaveBeenCalled();
  });

  it("takes a key back when the focused control goes away", () => {
    openOver(<Dialog>{SECTIONS}</Dialog>);
    act(() => button("Current").blur());
    expect(document.body).toHaveFocus();

    expect(fireEvent.keyDown(document.body, { key: "z", ctrlKey: true })).toBe(false);
    expect(onDocumentKey).not.toHaveBeenCalled();
    expect(button("Current")).toHaveFocus();
  });

  it("takes focus back from the document it covers", async () => {
    const user = userEvent.setup();
    openOver(<Dialog>{SECTIONS}</Dialog>);
    act(() => documentBox().focus());
    expect(button("Current")).toHaveFocus();
    await user.keyboard("a");
    expect(documentBox()).toHaveValue("");
  });

  it("leaves a popup drawn over both alone", async () => {
    const user = userEvent.setup();
    openOver(<Dialog>{createPortal(<input aria-label="Popup" />, document.body)}</Dialog>);
    act(() => screen.getByLabelText("Popup").focus());
    await user.keyboard("a");
    expect(screen.getByLabelText("Popup")).toHaveValue("a");
  });

  it.each([
    ["inside the dialog", () => button("Current")],
    ["outside it", () => document.body],
  ])("closes once on Escape pressed %s", (_where, target) => {
    const onClose = vi.fn();
    openOver(<Dialog onClose={onClose}>{SECTIONS}</Dialog>);
    fireEvent.keyDown(target(), { key: "a" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(target(), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes the top dialog alone, then hands focus to the one below", async () => {
    const user = userEvent.setup();
    const onCloseLower = vi.fn();
    render(<TwoDialogs onCloseLower={onCloseLower} />);
    await user.click(button("More"));
    expect(screen.getByRole("dialog", { name: "Upper" })).toHaveFocus();
    act(() => button("More").focus());
    expect(screen.getByRole("dialog", { name: "Upper" })).toHaveFocus();

    act(() => screen.getByRole("dialog", { name: "Upper" }).blur());
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Upper" })).not.toBeInTheDocument();
    expect(onCloseLower).not.toHaveBeenCalled();
    expect(button("More")).toHaveFocus();
  });
});
