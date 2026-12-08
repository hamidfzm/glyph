import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SettingsContext, type SettingsContextValue } from "@/contexts/SettingsContext";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { useRemarkPlugins } from "./useRemarkPlugins";

describe("useRemarkPlugins", () => {
  it("hands the wikilink plugin the answers of the index", () => {
    const resolutions = new Map([["a", "/w/a.md"]]);
    const { result } = renderHook(() =>
      useRemarkPlugins("", { resolutions, resolutionsPending: true }),
    );
    const wikilink = result.current.find((plugin) => Array.isArray(plugin));
    expect(wikilink).toEqual([expect.any(Function), { resolutions, pending: true }]);
  });

  it("returns the same list until what it is built from changes", () => {
    const { result, rerender } = renderHook(({ content }) => useRemarkPlugins(content), {
      initialProps: { content: "# A" },
    });
    const plugins = result.current;
    rerender({ content: "# B" });
    expect(result.current).toBe(plugins);
  });

  it("leaves emoji out while the setting is off", async () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      markdown: { ...DEFAULT_SETTINGS.markdown, emoji: false },
    };
    const off = renderHook(() => useRemarkPlugins("hi :smile:"), {
      wrapper: ({ children }) => (
        <SettingsContext.Provider value={{ settings } as unknown as SettingsContextValue}>
          {children}
        </SettingsContext.Provider>
      ),
    });
    const on = renderHook(() => useRemarkPlugins("hi :smile:"));
    await waitFor(() => expect(on.result.current).toHaveLength(off.result.current.length + 1));
  });
});
