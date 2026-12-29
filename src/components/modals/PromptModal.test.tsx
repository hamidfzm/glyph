import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { sizeScroller } from "@/test/scrollMetrics";
import { PromptModal } from "./PromptModal";

const defaultProps = {
  title: "Update links",
  message: "These files change:",
  onCancel: vi.fn(),
  actions: (
    <>
      <button type="button">Cancel</button>
      <button type="button" data-autofocus>
        Confirm
      </button>
    </>
  ),
  children: <p>Index.md</p>,
};

describe("PromptModal", () => {
  it("names the dialog by its title and describes it by its message", () => {
    render(<PromptModal {...defaultProps} />);
    const dialog = screen.getByRole("dialog", { name: "Update links" });
    expect(dialog).toHaveAccessibleDescription("These files change:");
    expect(screen.getByText("Index.md")).toBeInTheDocument();
  });

  it("skips its opening animation when a key raised it, whatever is pressed later", () => {
    fireEvent.pointerDown(document.body);
    const { unmount } = render(<PromptModal {...defaultProps} />);
    expect(screen.getByRole("dialog")).not.toHaveAttribute("data-instant");
    unmount();

    fireEvent.keyDown(document.body, { key: "F2" });
    const { rerender } = render(<PromptModal {...defaultProps} />);
    fireEvent.pointerDown(screen.getByRole("dialog"));
    rerender(<PromptModal {...defaultProps} />);
    expect(screen.getByRole("dialog")).toHaveAttribute("data-instant");
  });

  it("is described by the children it names when it has no message", () => {
    render(
      <PromptModal {...defaultProps} message={undefined} describedBy="first second">
        <p id="first">These break:</p>
        <p id="second">These change:</p>
      </PromptModal>,
    );
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription("These break: These change:");
    expect(screen.queryByText("These files change:")).not.toBeInTheDocument();
  });

  it("focuses the action marked for autofocus", () => {
    render(<PromptModal {...defaultProps} />);
    expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
  });

  it("keeps Tab inside the dialog so the app behind it cannot be edited", () => {
    render(<PromptModal {...defaultProps} />);
    const confirm = screen.getByRole("button", { name: "Confirm" });
    const cancel = screen.getByRole("button", { name: "Cancel" });

    // Confirm is last in the strip, so Tab wraps back to the first button.
    fireEvent.keyDown(confirm, { key: "Tab" });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(confirm).toHaveFocus();

    // Ordinary typing is left alone.
    fireEvent.keyDown(confirm, { key: "a" });
    expect(confirm).toHaveFocus();
  });

  it.each(["Update links", "Index.md"])(
    "keeps the trap after a click on %s takes focus off the buttons",
    async (text) => {
      const user = userEvent.setup();
      render(
        <>
          <button type="button">Behind</button>
          <PromptModal {...defaultProps} />
        </>,
      );

      await user.click(screen.getByText(text));
      expect(screen.getByRole("dialog")).toHaveFocus();
      await user.tab();
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

      await user.click(screen.getByText(text));
      await user.tab({ shift: true });
      expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
    },
  );

  it("does not answer to the held Enter that raised it", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <PromptModal
        {...defaultProps}
        actions={
          <button type="button" data-autofocus onClick={onConfirm}>
            Confirm
          </button>
        }
      />,
    );
    const confirm = screen.getByRole("button", { name: "Confirm" });
    const held = createEvent.keyDown(confirm, { key: "Enter", repeat: true });
    fireEvent(confirm, held);
    expect(held.defaultPrevented).toBe(true);

    await user.keyboard("{Enter}");
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  describe("scrolling a long list by keyboard", () => {
    /** The prompt's body, 500 px tall with `range` px more to scroll. */
    function renderScrolled(range = 2000, scrollTop = 1000) {
      render(<PromptModal {...defaultProps} />);
      const body = document.querySelector(".prompt-body") as HTMLElement;
      sizeScroller(body, range);
      body.scrollTop = scrollTop;
      return body;
    }

    function press(target: HTMLElement, init: KeyboardEventInit) {
      const event = createEvent.keyDown(target, init);
      fireEvent(target, event);
      return event;
    }

    it.each([
      ["ArrowDown", 1040],
      ["ArrowUp", 960],
      ["PageDown", 1450],
      ["PageUp", 550],
      ["Home", 0],
      ["End", 2500],
    ])("scrolls on %s while a button has focus", (key, scrollTop) => {
      const body = renderScrolled();
      const confirm = screen.getByRole("button", { name: "Confirm" });
      const event = press(confirm, { key });
      expect(body.scrollTop).toBe(scrollTop);
      // Else the browser scrolls what is behind the prompt too.
      expect(event.defaultPrevented).toBe(true);
      expect(confirm).toHaveFocus();
    });

    it.each([
      ["{End}", 2500],
      [" ", 1450],
    ])("scrolls on %j after a click on the list", async (key, scrollTop) => {
      const user = userEvent.setup();
      const body = renderScrolled();
      await user.click(screen.getByText("Index.md"));
      await user.keyboard(key);
      expect(body.scrollTop).toBe(scrollTop);
    });

    it("leaves the keys of a field above the prompt alone", () => {
      const body = renderScrolled();
      render(<input />);
      expect(press(screen.getByRole("textbox"), { key: "Home" }).defaultPrevented).toBe(false);
      expect(body.scrollTop).toBe(1000);
    });

    it.each(["shiftKey", "ctrlKey", "altKey", "metaKey"])(
      "does not scroll on a key held with %s",
      (modifier) => {
        const body = renderScrolled();
        const event = press(screen.getByRole("dialog"), { key: "End", [modifier]: true });
        expect(body.scrollTop).toBe(1000);
        expect(event.defaultPrevented).toBe(false);
      },
    );

    it("leaves the keys that press a button alone", () => {
      const body = renderScrolled();
      const confirm = screen.getByRole("button", { name: "Confirm" });
      for (const key of ["Enter", " "]) {
        expect(press(confirm, { key }).defaultPrevented).toBe(false);
      }
      expect(body.scrollTop).toBe(1000);
    });
  });

  it("keeps the app's document shortcuts, undo among them, from its keys", () => {
    const onDocumentKey = vi.fn();
    document.addEventListener("keydown", onDocumentKey);
    render(<PromptModal {...defaultProps} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Confirm" }), { key: "z", ctrlKey: true });
    expect(onDocumentKey).not.toHaveBeenCalled();
    document.removeEventListener("keydown", onDocumentKey);
  });

  it("returns focus to where it was when the prompt closes", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();

    const { unmount } = render(<PromptModal {...defaultProps} />);
    expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
    unmount();

    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("cancels once on Escape pressed on one of its buttons", () => {
    const onCancel = vi.fn();
    render(<PromptModal {...defaultProps} onCancel={onCancel} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Confirm" }), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("cancels on Escape and on nothing else", () => {
    const onCancel = vi.fn();
    render(<PromptModal {...defaultProps} onCancel={onCancel} />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
