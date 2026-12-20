import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useElementSize } from "./useElementSize";

/** An element that measures as whatever `size` says at the time. */
function elementSized(size: { width: number; height: number }): HTMLDivElement {
  const element = document.createElement("div");
  vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => ({ ...size }) as DOMRect);
  return element;
}

/** A ResizeObserver whose notifications the test fires by hand. */
function stubResizeObserver() {
  const observers: Array<{ notify: () => void; element: Element | null; connected: boolean }> = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly entry: (typeof observers)[number];
      constructor(notify: () => void) {
        this.entry = { notify, element: null, connected: false };
        observers.push(this.entry);
      }
      observe(element: Element) {
        this.entry.element = element;
        this.entry.connected = true;
      }
      disconnect() {
        this.entry.connected = false;
      }
    },
  );
  return observers;
}

describe("useElementSize", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports zero size before an element is attached", () => {
    const { result } = renderHook(() => useElementSize<HTMLDivElement>());
    expect(result.current.size).toEqual({ width: 0, height: 0 });
  });

  it("measures an element that attaches after the hook mounted", () => {
    const { result } = renderHook(() => useElementSize<HTMLDivElement>());
    act(() => result.current.ref(elementSized({ width: 640, height: 480 })));
    expect(result.current.size).toEqual({ width: 640, height: 480 });
  });

  it("tracks window resizes when ResizeObserver is absent", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const size = { width: 100, height: 50 };
    const { result } = renderHook(() => useElementSize<HTMLDivElement>());
    act(() => result.current.ref(elementSized(size)));
    expect(result.current.size).toEqual({ width: 100, height: 50 });

    size.width = 250;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(result.current.size).toEqual({ width: 250, height: 50 });
  });

  it("stops tracking window resizes once the element is gone", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const size = { width: 100, height: 50 };
    const { result } = renderHook(() => useElementSize<HTMLDivElement>());
    act(() => result.current.ref(elementSized(size)));
    act(() => result.current.ref(null));

    size.width = 250;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(result.current.size).toEqual({ width: 100, height: 50 });
  });

  it("does not produce a new size object when measurements are unchanged", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { result } = renderHook(() => useElementSize<HTMLDivElement>());
    act(() => result.current.ref(elementSized({ width: 100, height: 50 })));
    const first = result.current.size;

    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(result.current.size).toBe(first);
  });

  it("observes via ResizeObserver when available", () => {
    const observers = stubResizeObserver();
    const size = { width: 10, height: 10 };
    const element = elementSized(size);
    const { result, unmount } = renderHook(() => useElementSize<HTMLDivElement>());
    act(() => result.current.ref(element));
    expect(observers).toHaveLength(1);
    expect(observers[0].element).toBe(element);

    size.width = 99;
    act(() => observers[0].notify());
    expect(result.current.size.width).toBe(99);

    unmount();
    expect(observers[0].connected).toBe(false);
  });

  it("follows the element when another one takes its place", () => {
    const observers = stubResizeObserver();
    const { result } = renderHook(() => useElementSize<HTMLDivElement>());
    act(() => result.current.ref(elementSized({ width: 10, height: 10 })));

    // The container leaves with the last note and a new one arrives with the next.
    act(() => result.current.ref(null));
    const next = elementSized({ width: 300, height: 200 });
    act(() => result.current.ref(next));

    expect(result.current.size).toEqual({ width: 300, height: 200 });
    expect(observers.map((observer) => observer.connected)).toEqual([false, true]);
    expect(observers[1].element).toBe(next);
  });
});
