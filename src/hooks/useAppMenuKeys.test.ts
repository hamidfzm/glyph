import { fireEvent, render, renderHook } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContextMenu } from "@/components/menu/ContextMenu";
import { useAppMenuKeys } from "./useAppMenuKeys";

function setup(over: { isEnabled?: boolean; isOpen?: boolean } = {}) {
  const open = vi.fn();
  const close = vi.fn();
  renderHook(() => useAppMenuKeys({ isEnabled: true, isOpen: false, open, close, ...over }));
  return { open, close };
}

const down = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.body, { key, ...init });
const up = (key: string) => fireEvent.keyUp(document.body, { key });

describe("useAppMenuKeys", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("opens on F10 and on Alt pressed alone", () => {
    const { open } = setup();
    expect(down("F10")).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);

    down("Alt");
    down("Alt", { repeat: true });
    expect(open).toHaveBeenCalledTimes(1);
    expect(up("Alt")).toBe(false);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("closes an open menu with the same keys", () => {
    const { open, close } = setup({ isOpen: true });
    down("F10");
    down("Alt");
    up("Alt");
    expect(close).toHaveBeenCalledTimes(2);
    expect(open).not.toHaveBeenCalled();
  });

  it.each([
    ["a shortcut", () => down("ArrowLeft", { altKey: true })],
    ["a press", () => fireEvent.pointerDown(document.body)],
    ["a scroll", () => fireEvent.wheel(document.body)],
    ["a switch to another window", () => fireEvent.blur(window)],
  ])("leaves Alt alone when it was held for %s", (_name, interrupt) => {
    const { open } = setup();
    down("Alt");
    interrupt();
    up("Alt");
    expect(open).not.toHaveBeenCalled();
  });

  it("leaves Alt with another modifier, AltGr and Shift+F10 alone", () => {
    const { open } = setup();
    down("Alt", { ctrlKey: true });
    up("Alt");
    down("AltGraph");
    up("AltGraph");
    down("F10", { shiftKey: true });
    expect(open).not.toHaveBeenCalled();
  });

  it.each([
    ["a dialog", '<div role="dialog" aria-modal="true"></div>'],
    ["the editor's menu", '<div class="cm-editor-menu"></div>'],
    ["the spelling menu", '<div class="spellcheck-menu"></div>'],
  ])("does not open over %s", (_name, html) => {
    document.body.innerHTML = html;
    const { open } = setup();
    down("F10");
    expect(open).not.toHaveBeenCalled();
  });

  it("does not open over a right-click menu", () => {
    const items = [{ kind: "action" as const, label: "Copy", onSelect: vi.fn() }];
    const { unmount } = render(
      createElement(ContextMenu, { menu: { x: 0, y: 0, items }, onClose: vi.fn() }),
    );
    const { open } = setup();
    down("F10");
    expect(open).not.toHaveBeenCalled();
    unmount();
    down("F10");
    expect(open).toHaveBeenCalledOnce();
  });

  it.each([
    ["a palette that is still closing", '<div role="dialog" aria-modal="true" inert></div>'],
    // The sanitizer keeps both.
    [
      "a document that calls a drawing a menu",
      '<div id="root"><main><svg role="menu"></svg><p class="cm-editor-menu"></p></main></div>',
    ],
  ])("opens over %s", (_name, html) => {
    document.body.innerHTML = html;
    const { open } = setup();
    down("F10");
    expect(open).toHaveBeenCalledOnce();
  });

  it("holds keys back from the document until an opened menu is there to take them", () => {
    const behind = vi.fn();
    document.body.addEventListener("keydown", behind);
    const { close } = setup({ isOpen: true });
    expect(down("f")).toBe(false);
    expect(down("s", { ctrlKey: true })).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(down("Escape")).toBe(false);
    expect(close).toHaveBeenCalledOnce();
    expect(behind).not.toHaveBeenCalled();
    expect(down("F4", { altKey: true })).toBe(true);

    document.body.innerHTML = '<div class="cm-editor-menu"></div>';
    expect(down("f")).toBe(true);
    document.body.removeEventListener("keydown", behind);
  });

  it("opens once while F10 is held", () => {
    const { open } = setup();
    down("F10");
    expect(down("F10", { repeat: true })).toBe(false);
    expect(open).toHaveBeenCalledOnce();
  });

  it("does nothing where the system has a menu bar", () => {
    const { open } = setup({ isEnabled: false });
    down("F10");
    expect(open).not.toHaveBeenCalled();
  });
});
