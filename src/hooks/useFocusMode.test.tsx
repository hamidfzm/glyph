import { act, fireEvent, render, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useFocusMode } from "./useFocusMode";

function renderActive() {
  const hook = renderHook(({ hasDocument }) => useFocusMode(hasDocument), {
    initialProps: { hasDocument: true },
  });
  act(() => hook.result.current.toggle());
  expect(hook.result.current.active).toBe(true);
  return hook;
}

const pressEscape = (init = {}) => fireEvent.keyDown(document.body, { key: "Escape", ...init });

describe("useFocusMode", () => {
  it("goes on and off with its command", () => {
    const { result } = renderActive();
    act(() => result.current.toggle());
    expect(result.current.active).toBe(false);
  });

  it("does not start without a document", () => {
    const { result } = renderHook(() => useFocusMode(false));
    act(() => result.current.toggle());
    expect(result.current.active).toBe(false);
  });

  it("ends with the last document and does not come back with the next", () => {
    const { result, rerender } = renderActive();
    rerender({ hasDocument: false });
    expect(result.current.active).toBe(false);
    rerender({ hasDocument: true });
    expect(result.current.active).toBe(false);
  });

  it("leaves on Escape, and on no other key", () => {
    const { result } = renderActive();
    fireEvent.keyDown(document.body, { key: "a" });
    expect(result.current.active).toBe(true);
    pressEscape();
    expect(result.current.active).toBe(false);
  });

  it("stays when something else took the Escape", () => {
    const { result } = renderActive();
    const { container } = render(
      <input onKeyDown={(event) => event.preventDefault()} aria-label="field" />,
    );
    fireEvent.keyDown(container.querySelector("input") as HTMLElement, { key: "Escape" });
    expect(result.current.active).toBe(true);
  });

  it("stays when the Escape closed a dialog, even one that is gone by then", () => {
    const { result } = renderActive();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    document.addEventListener("keydown", () => dialog.remove(), { once: true });
    pressEscape();
    expect(dialog.isConnected).toBe(false);
    expect(result.current.active).toBe(true);
    pressEscape();
    expect(result.current.active).toBe(false);
  });

  it("does not count a dialog that is already closing", () => {
    const { result } = renderActive();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("inert", "");
    document.body.append(dialog);
    pressEscape();
    dialog.remove();
    expect(result.current.active).toBe(false);
  });

  it("leaves an Escape that cancels a composition to the input method", () => {
    const { result } = renderActive();
    pressEscape({ isComposing: true });
    expect(result.current.active).toBe(true);
  });
});
