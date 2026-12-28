import { act, fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeaveFocusButton } from "./LeaveFocusButton";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const button = () => screen.getByRole("button", { name: /Leave Focus Mode/ });

/** WebKit drops the focus of what focus mode hid, once the page has painted. */
function Browser({ field }: { field: HTMLElement }) {
  useLayoutEffect(() => field.blur(), [field]);
  return null;
}

describe("LeaveFocusButton", () => {
  it("shows on the way in, fades, and shows again when the pointer moves", () => {
    render(<LeaveFocusButton onLeave={vi.fn()} />);
    expect(button()).toHaveAttribute("data-awake");
    act(() => vi.advanceTimersByTime(2000));
    expect(button()).not.toHaveAttribute("data-awake");

    fireEvent.pointerMove(window);
    expect(button()).toHaveAttribute("data-awake");
    act(() => vi.advanceTimersByTime(1500));
    fireEvent.pointerMove(window);
    act(() => vi.advanceTimersByTime(1500));
    expect(button()).toHaveAttribute("data-awake");
    act(() => vi.advanceTimersByTime(500));
    expect(button()).not.toHaveAttribute("data-awake");
  });

  it("leaves on click", () => {
    const onLeave = vi.fn();
    render(<LeaveFocusButton onLeave={onLeave} />);
    fireEvent.click(button());
    expect(onLeave).toHaveBeenCalledOnce();
  });

  // jsdom lays nothing out, so an element says itself whether it is on screen.
  it("takes the focus from a hidden field, and only from a hidden one", () => {
    const field = document.createElement("input");
    document.body.append(field);
    const shown = vi.spyOn(field, "getClientRects");

    shown.mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    field.focus();
    const visible = render(<LeaveFocusButton onLeave={vi.fn()} />);
    expect(field).toHaveFocus();
    visible.unmount();

    shown.mockReturnValue([] as unknown as DOMRectList);
    const { unmount } = render(<LeaveFocusButton onLeave={vi.fn()} />);
    expect(document.body).toHaveFocus();
    unmount();
    expect(field).toHaveFocus();

    // The title bar's tabs keep their place, unseen.
    shown.mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    field.style.visibility = "hidden";
    render(<LeaveFocusButton onLeave={vi.fn()} />);
    expect(document.body).toHaveFocus();
    field.remove();
  });

  it("notes what had the focus before the browser can drop it", () => {
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    const { unmount } = render(
      <>
        <LeaveFocusButton onLeave={vi.fn()} />
        <Browser field={field} />
      </>,
    );
    expect(document.body).toHaveFocus();
    unmount();
    expect(field).toHaveFocus();
    field.remove();
  });

  it("gives the focus back on the way out, unless something else has it", () => {
    const row = document.createElement("button");
    const other = document.createElement("button");
    document.body.append(row, other);

    row.focus();
    const first = render(<LeaveFocusButton onLeave={vi.fn()} />);
    button().focus();
    first.unmount();
    expect(row).toHaveFocus();

    const again = render(<LeaveFocusButton onLeave={vi.fn()} />);
    other.focus();
    again.unmount();
    expect(other).toHaveFocus();
    row.remove();
    other.remove();
  });

  it("keeps the Enter that left focus mode from what gets the focus back", () => {
    const field = document.createElement("textarea");
    const handleKeyDown = vi.fn();
    field.addEventListener("keydown", handleKeyDown);
    document.body.append(field);
    field.focus();
    const { unmount } = render(<LeaveFocusButton onLeave={vi.fn()} />);
    button().focus();
    unmount();

    expect(fireEvent.keyDown(field, { key: "Enter", repeat: true })).toBe(false);
    expect(handleKeyDown).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "a" });
    fireEvent.keyDown(field, { key: "a", repeat: true });
    expect(handleKeyDown).toHaveBeenCalledTimes(2);
    field.remove();
  });
});
