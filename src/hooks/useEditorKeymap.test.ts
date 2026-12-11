import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KeymapExtensions } from "@/lib/editorKeymap";
import type { EditorKeymap } from "@/lib/settings";
import { expectConsole } from "@/test/consoleGuard";
import { type Deferred, deferred } from "@/test/deferred";

const { loadEditorKeymap } = vi.hoisted(() => ({ loadEditorKeymap: vi.fn() }));
vi.mock("@/lib/editorKeymap", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/editorKeymap")>()),
  loadEditorKeymap,
}));

import { DEFAULT_KEYMAP } from "@/lib/editorKeymap";
import { useEditorKeymap } from "./useEditorKeymap";

const VIM: KeymapExtensions = { leading: [[]], extraKeys: [] };
const VSCODE: KeymapExtensions = { leading: [], extraKeys: [{ key: "Mod-d" }] };

function gateLoads(): Record<string, Deferred<KeymapExtensions>> {
  const loads: Record<string, Deferred<KeymapExtensions>> = {};
  loadEditorKeymap.mockImplementation((preset: EditorKeymap) => {
    loads[preset] = deferred<KeymapExtensions>();
    return loads[preset].promise;
  });
  return loads;
}

const loading = { extensions: null, unavailable: false };
const ready = (extensions: KeymapExtensions) => ({ extensions, unavailable: false });

afterEach(() => {
  loadEditorKeymap.mockReset();
});

describe("useEditorKeymap", () => {
  it("returns the default keymap on the first render, without loading anything", () => {
    const { result } = renderHook(() => useEditorKeymap("default"));
    expect(result.current).toEqual(ready(DEFAULT_KEYMAP));
    expect(loadEditorKeymap).not.toHaveBeenCalled();
  });

  it("returns no extensions while the vim keymap loads, then the loaded ones", async () => {
    const loads = gateLoads();
    const { result } = renderHook(() => useEditorKeymap("vim"));
    expect(result.current).toEqual(loading);

    await act(async () => loads.vim.resolve(VIM));
    expect(result.current).toEqual(ready(VIM));
  });

  it("falls back to the default keymap, marked unavailable, when the preset cannot load", async () => {
    expectConsole(/The vim keymap failed to load/);
    const loads = gateLoads();
    const { result } = renderHook(() => useEditorKeymap("vim"));

    await act(async () => loads.vim.reject(new Error("chunk failed")));
    expect(result.current).toEqual({ extensions: DEFAULT_KEYMAP, unavailable: true });
  });

  it("shows no earlier failure while a return to the preset tries again", async () => {
    expectConsole(/The vim keymap failed to load/);
    const loads = gateLoads();
    const { result, rerender } = renderHook(({ preset }) => useEditorKeymap(preset), {
      initialProps: { preset: "vim" as EditorKeymap },
    });
    await act(async () => loads.vim.reject(new Error("chunk failed")));
    rerender({ preset: "default" });

    rerender({ preset: "vim" });
    expect(result.current).toEqual(loading);
    await act(async () => loads.vim.resolve(VIM));
    expect(result.current).toEqual(ready(VIM));
  });

  it("ignores a failure that lands after the preset changed", async () => {
    expectConsole(/The vim keymap failed to load/);
    const loads = gateLoads();
    const { result, rerender } = renderHook(({ preset }) => useEditorKeymap(preset), {
      initialProps: { preset: "vim" as EditorKeymap },
    });
    rerender({ preset: "vscode" });

    await act(async () => loads.vim.reject(new Error("chunk failed")));
    expect(result.current).toEqual(loading);
  });

  it("ignores a load that lands after the preset changed", async () => {
    const loads = gateLoads();
    const { result, rerender } = renderHook(({ preset }) => useEditorKeymap(preset), {
      initialProps: { preset: "vim" as EditorKeymap },
    });
    rerender({ preset: "vscode" });

    await act(async () => loads.vim.resolve(VIM));
    expect(result.current).toEqual(loading);

    await act(async () => loads.vscode.resolve(VSCODE));
    expect(result.current).toEqual(ready(VSCODE));
  });

  it("drops a loaded preset as soon as the setting moves away from it", async () => {
    const loads = gateLoads();
    const { result, rerender } = renderHook(({ preset }) => useEditorKeymap(preset), {
      initialProps: { preset: "vim" as EditorKeymap },
    });
    await act(async () => loads.vim.resolve(VIM));

    rerender({ preset: "vscode" });
    expect(result.current).toEqual(loading);
    rerender({ preset: "default" });
    expect(result.current).toEqual(ready(DEFAULT_KEYMAP));
  });
});
