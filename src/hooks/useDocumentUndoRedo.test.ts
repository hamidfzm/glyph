import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { coverApp } from "@/lib/appCover";
import { useDocumentUndoRedo } from "./useDocumentUndoRedo";

function dispatch(init: KeyboardEventInit, target?: Element) {
  const event = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
  // KeyboardEvent.target is read-only after dispatch; tests need to assert from
  // a chosen element, so override the getter.
  Object.defineProperty(event, "target", { value: target ?? document.body });
  document.dispatchEvent(event);
  return event;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useDocumentUndoRedo", () => {
  it("calls onUndo for Cmd+Z on macOS when focus is outside the editor", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    renderHook(() =>
      useDocumentUndoRedo({ activeTabId: "tab-1", platform: "macos", onUndo, onRedo }),
    );
    const event = dispatch({ code: "KeyZ", key: "z", metaKey: true });
    expect(onUndo).toHaveBeenCalledWith("tab-1");
    expect(onRedo).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves undo to what covers the document, such as a plugin overlay or the image viewer", () => {
    const onUndo = vi.fn();
    renderHook(() =>
      useDocumentUndoRedo({ activeTabId: "tab-1", platform: "macos", onUndo, onRedo: vi.fn() }),
    );
    const uncover = coverApp("above");
    const event = dispatch({ code: "KeyZ", key: "z", metaKey: true });
    uncover();
    expect(onUndo).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it.each([
    ["<textarea></textarea>", false],
    ["<input>", false],
    ["<div contenteditable='true'></div>", false],
    ["<input type='checkbox'>", true],
    ["<button></button>", true],
  ])("in a plugin's editable view, from %s, undoes the document: %s", (html, undoes) => {
    const onUndo = vi.fn();
    renderHook(() =>
      useDocumentUndoRedo({ activeTabId: "tab-1", platform: "macos", onUndo, onRedo: vi.fn() }),
    );
    document.body.innerHTML = `<div data-editable-view>${html}</div>`;
    const target = document.querySelector("[data-editable-view] > *") as Element;
    const event = dispatch({ code: "KeyZ", key: "z", metaKey: true }, target);
    expect(onUndo).toHaveBeenCalledTimes(undoes ? 1 : 0);
    expect(event.defaultPrevented).toBe(undoes);
  });

  it("calls onRedo for Shift+Cmd+Z", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    renderHook(() =>
      useDocumentUndoRedo({ activeTabId: "tab-1", platform: "macos", onUndo, onRedo }),
    );
    dispatch({ code: "KeyZ", key: "z", metaKey: true, shiftKey: true });
    expect(onRedo).toHaveBeenCalledWith("tab-1");
    expect(onUndo).not.toHaveBeenCalled();
  });

  it("treats Ctrl+Y as redo on Windows/Linux", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    renderHook(() =>
      useDocumentUndoRedo({ activeTabId: "tab-1", platform: "windows", onUndo, onRedo }),
    );
    dispatch({ code: "KeyY", key: "y", ctrlKey: true });
    expect(onRedo).toHaveBeenCalledWith("tab-1");
  });

  it("does not treat Ctrl+Y as redo on macOS", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    renderHook(() =>
      useDocumentUndoRedo({ activeTabId: "tab-1", platform: "macos", onUndo, onRedo }),
    );
    dispatch({ code: "KeyY", key: "y", metaKey: true });
    expect(onRedo).not.toHaveBeenCalled();
  });

  it("defers to CodeMirror when focus is inside .cm-editor", () => {
    const editor = document.createElement("div");
    editor.className = "cm-editor";
    const input = document.createElement("textarea");
    editor.appendChild(input);
    document.body.appendChild(editor);

    const onUndo = vi.fn();
    const onRedo = vi.fn();
    renderHook(() =>
      useDocumentUndoRedo({ activeTabId: "tab-1", platform: "macos", onUndo, onRedo }),
    );
    const event = dispatch({ code: "KeyZ", key: "z", metaKey: true }, input);
    expect(onUndo).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it.each([
    ["the text field being typed in, such as the search or the palette", "text", false],
    ["the document from one of its checkboxes", "checkbox", true],
    ["a canvas from the color picker in its toolbar", "color", true],
  ])("undoes %s", (_what, type, isDocument) => {
    const field = document.createElement("input");
    field.type = type;
    document.body.append(field);
    const onUndo = vi.fn();
    renderHook(() =>
      useDocumentUndoRedo({ activeTabId: "tab-1", platform: "linux", onUndo, onRedo: vi.fn() }),
    );
    const event = dispatch({ code: "KeyZ", key: "z", ctrlKey: true }, field);
    expect(onUndo).toHaveBeenCalledTimes(isDocument ? 1 : 0);
    expect(event.defaultPrevented).toBe(isDocument);
  });

  it("is a no-op when no tab is active", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    renderHook(() => useDocumentUndoRedo({ activeTabId: null, platform: "macos", onUndo, onRedo }));
    dispatch({ code: "KeyZ", key: "z", metaKey: true });
    expect(onUndo).not.toHaveBeenCalled();
  });

  it("ignores keys that do not match either shortcut", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    renderHook(() =>
      useDocumentUndoRedo({ activeTabId: "tab-1", platform: "macos", onUndo, onRedo }),
    );
    dispatch({ code: "KeyA", key: "a", metaKey: true });
    dispatch({ code: "KeyZ", key: "z" }); // no modifier
    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();
  });
});
