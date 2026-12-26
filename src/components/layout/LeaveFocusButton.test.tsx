import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeaveFocusButton } from "./LeaveFocusButton";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const button = () => screen.getByRole("button", { name: /Leave Focus Mode/ });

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
});
