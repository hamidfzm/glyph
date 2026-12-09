import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KeymapExtensions } from "@/lib/editorKeymap";
import type { EditorKeymap } from "@/lib/settings";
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

afterEach(() => {
  loadEditorKeymap.mockReset();
});

describe("useEditorKeymap", () => {
  it("returns the default keymap on the first render, without loading anything", () => {
    const { result } = renderHook(() => useEditorKeymap("default"));
    expect(result.current).toBe(DEFAULT_KEYMAP);
    expect(loadEditorKeymap).not.toHaveBeenCalled();
  });

  it("returns null while the vim keymap loads, then the loaded extensions", async () => {
    const loads = gateLoads();
    const { result } = renderHook(() => useEditorKeymap("vim"));
    expect(result.current).toBeNull();

    await act(async () => loads.vim.resolve(VIM));
    expect(result.current).toBe(VIM);
  });

  it("ignores a load that lands after the preset changed", async () => {
    const loads = gateLoads();
    const { result, rerender } = renderHook(({ preset }) => useEditorKeymap(preset), {
      initialProps: { preset: "vim" as EditorKeymap },
    });
    rerender({ preset: "vscode" });

    await act(async () => loads.vim.resolve(VIM));
    expect(result.current).toBeNull();

    await act(async () => loads.vscode.resolve(VSCODE));
    expect(result.current).toBe(VSCODE);
  });

  it("drops a loaded preset as soon as the setting moves away from it", async () => {
    const loads = gateLoads();
    const { result, rerender } = renderHook(({ preset }) => useEditorKeymap(preset), {
      initialProps: { preset: "vim" as EditorKeymap },
    });
    await act(async () => loads.vim.resolve(VIM));

    rerender({ preset: "vscode" });
    expect(result.current).toBeNull();
    rerender({ preset: "default" });
    expect(result.current).toBe(DEFAULT_KEYMAP);
  });
});
