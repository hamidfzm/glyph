import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useLanguageVersion } from "./useLanguageVersion";

/** The app's language switch in miniature: `fire` plays one. */
function fakeI18n() {
  const listeners = new Set<() => void>();
  return {
    onLanguageChange: vi.fn((listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
    fire: () => {
      for (const listener of [...listeners]) listener();
    },
    listenerCount: () => listeners.size,
  };
}

describe("useLanguageVersion", () => {
  it("renders again with a new number on every language switch", () => {
    const i18n = fakeI18n();
    const renders = vi.fn();
    const { result } = renderHook(() => {
      renders();
      return useLanguageVersion(i18n);
    });
    const first = result.current;
    renders.mockClear();

    act(() => i18n.fire());
    expect(renders).toHaveBeenCalledOnce();
    expect(result.current).not.toBe(first);

    const second = result.current;
    act(() => i18n.fire());
    expect(result.current).not.toBe(second);
  });

  it("subscribes once, however often it renders", () => {
    const i18n = fakeI18n();
    const { rerender } = renderHook(() => useLanguageVersion(i18n));
    rerender();
    act(() => i18n.fire());

    expect(i18n.onLanguageChange).toHaveBeenCalledOnce();
  });

  it("stops listening once unmounted", () => {
    const i18n = fakeI18n();
    const { unmount } = renderHook(() => useLanguageVersion(i18n));
    expect(i18n.listenerCount()).toBe(1);

    unmount();
    expect(i18n.listenerCount()).toBe(0);
  });
});
