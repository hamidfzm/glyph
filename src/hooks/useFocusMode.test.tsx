import { act, fireEvent, render, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { coverApp } from "@/lib/appCover";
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

  it("stays as it is for a command run under a dialog, which hides the result", () => {
    const { result } = renderActive();
    const uncover = coverApp("above");
    act(() => result.current.toggle());
    act(() => result.current.leave());
    expect(result.current.active).toBe(true);
    uncover();
    act(() => result.current.leave());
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

  it.each([
    ["a dialog that is closing", '<div role="dialog" inert></div>'],
    ["a dialog whose wrapper is closing", '<div inert><div role="dialog"></div></div>'],
    ["a drawing in the document with the role", '<svg role="dialog"></svg>'],
  ])("leaves past %s", (_case, html) => {
    const { result } = renderActive();
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    pressEscape();
    host.remove();
    expect(result.current.active).toBe(false);
  });

  it("does not leave on the repeats of a held Escape that closed something", () => {
    const { result } = renderActive();
    pressEscape({ repeat: true });
    expect(result.current.active).toBe(true);
  });

  it("leaves an Escape that cancels a composition to the input method", () => {
    const { result } = renderActive();
    pressEscape({ isComposing: true });
    expect(result.current.active).toBe(true);
  });
});
