import { listen } from "@tauri-apps/api/event";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { coverApp } from "@/lib/appCover";
import { useCommandPalette } from "./useCommandPalette";

function dispatch(init: KeyboardEventInit, target?: Element) {
  const event = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
  Object.defineProperty(event, "target", { value: target ?? document.body });
  act(() => {
    document.dispatchEvent(event);
  });
  return event;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useCommandPalette", () => {
  it("starts closed with an empty query", () => {
    const { result } = renderHook(() => useCommandPalette({ platform: "macos" }));
    expect(result.current.open).toBe(false);
    expect(result.current.query).toBe("");
  });

  it("opens on Cmd+K (macOS)", () => {
    const { result } = renderHook(() => useCommandPalette({ platform: "macos" }));
    const event = dispatch({ code: "KeyK", key: "k", metaKey: true });
    expect(result.current.open).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it("opens on Ctrl+K (windows / linux)", () => {
    const { result } = renderHook(() => useCommandPalette({ platform: "linux" }));
    dispatch({ code: "KeyK", key: "k", ctrlKey: true });
    expect(result.current.open).toBe(true);
  });

  it("toggles closed on repeat shortcut", () => {
    const { result } = renderHook(() => useCommandPalette({ platform: "macos" }));
    dispatch({ code: "KeyK", key: "k", metaKey: true });
    expect(result.current.open).toBe(true);
    dispatch({ code: "KeyK", key: "k", metaKey: true });
    expect(result.current.open).toBe(false);
  });

  it("does not steal Cmd+K when focus is inside .cm-editor", () => {
    const editor = document.createElement("div");
    editor.className = "cm-editor";
    document.body.appendChild(editor);
    const { result } = renderHook(() => useCommandPalette({ platform: "macos" }));
    const event = dispatch({ code: "KeyK", key: "k", metaKey: true }, editor);
    expect(result.current.open).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it("opens from inside the editor on Linux", () => {
    const editor = document.createElement("div");
    editor.className = "cm-editor";
    document.body.appendChild(editor);
    const { result } = renderHook(() => useCommandPalette({ platform: "linux" }));
    dispatch({ code: "KeyK", key: "k", ctrlKey: true }, editor);
    expect(result.current.open).toBe(true);
  });

  it("clears the query when opened via the shortcut", () => {
    const { result } = renderHook(() => useCommandPalette({ platform: "macos" }));
    act(() => result.current.openPalette());
    act(() => result.current.setQuery("foo"));
    expect(result.current.query).toBe("foo");
    act(() => result.current.closePalette());
    dispatch({ code: "KeyK", key: "k", metaKey: true });
    expect(result.current.open).toBe(true);
    expect(result.current.query).toBe("");
  });

  it("closePalette closes without changing the query", () => {
    const { result } = renderHook(() => useCommandPalette({ platform: "macos" }));
    act(() => result.current.openPalette());
    act(() => result.current.setQuery("file"));
    act(() => result.current.closePalette());
    expect(result.current.open).toBe(false);
    expect(result.current.query).toBe("file");
  });

  it("ignores keys that don't match the palette shortcut", () => {
    const { result } = renderHook(() => useCommandPalette({ platform: "macos" }));
    dispatch({ code: "KeyK", key: "k" });
    expect(result.current.open).toBe(false);
    dispatch({ code: "KeyK", key: "k", metaKey: true, shiftKey: true });
    expect(result.current.open).toBe(false);
    dispatch({ code: "KeyJ", key: "j", metaKey: true });
    expect(result.current.open).toBe(false);
  });

  it("opens when the menu-open-command-palette event fires", async () => {
    const handlers = new Map<string, (event: { payload: unknown }) => void>();
    vi.mocked(listen).mockImplementation(((name: string, cb: (e: { payload: unknown }) => void) => {
      handlers.set(name, cb);
      return Promise.resolve(() => handlers.delete(name));
    }) as unknown as typeof listen);

    const { result } = renderHook(() => useCommandPalette({ platform: "linux" }));
    await waitFor(() => expect(handlers.has("menu-open-command-palette")).toBe(true));

    act(() => {
      handlers.get("menu-open-command-palette")?.({ payload: undefined });
    });
    expect(result.current.open).toBe(true);
    expect(result.current.query).toBe("");
  });

  it.each([
    ["the menu", (palette: { openPalette: () => void }) => act(() => palette.openPalette())],
    ["its shortcut", () => dispatch({ code: "KeyK", key: "k", ctrlKey: true })],
  ])("stays closed when %s asks for it under a dialog that would cover it", (_name, ask) => {
    const { result } = renderHook(() => useCommandPalette({ platform: "windows" }));
    const uncover = coverApp("settings");
    ask(result.current);
    expect(result.current.open).toBe(false);

    uncover();
    ask(result.current);
    expect(result.current.open).toBe(true);
  });

  it("unsubscribes from the menu-open-command-palette listener on unmount", async () => {
    const unlisten = vi.fn();
    vi.mocked(listen).mockImplementation(((name: string) => {
      if (name === "menu-open-command-palette") return Promise.resolve(unlisten);
      return Promise.resolve(vi.fn());
    }) as unknown as typeof listen);

    const { unmount } = renderHook(() => useCommandPalette({ platform: "linux" }));
    // Let the listener promise resolve before unmounting.
    await Promise.resolve();
    unmount();
    await waitFor(() => expect(unlisten).toHaveBeenCalled());
  });

  it("openPalette clears the previous query", () => {
    const { result } = renderHook(() => useCommandPalette({ platform: "macos" }));
    act(() => result.current.openPalette());
    act(() => result.current.setQuery("stale"));
    act(() => result.current.closePalette());
    act(() => result.current.openPalette());
    expect(result.current.open).toBe(true);
    expect(result.current.query).toBe("");
  });
});
