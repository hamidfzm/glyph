import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreRaf, stubRaf } from "@/test/raf";
import { captureResizeObserver } from "@/test/scrollMetrics";
import { restoreScroll } from "./restoreScroll";

let raf: ReturnType<typeof stubRaf>;
let layOut: () => void;
let reachable = 0;

/** A scroller that clamps as a browser does, to how far its content reaches. */
function makeScroller(): HTMLElement {
  const el = document.createElement("div");
  let top = 0;
  Object.defineProperty(el, "scrollTop", {
    get: () => top,
    set: (value: number) => {
      top = Math.min(value, reachable);
    },
  });
  return el;
}

beforeEach(() => {
  raf = stubRaf();
  layOut = captureResizeObserver();
  reachable = 0;
});

afterEach(() => {
  restoreRaf();
  vi.unstubAllGlobals();
});

describe("restoreScroll", () => {
  it("waits for content drawn after the mount, then leaves the scroller alone", () => {
    const scroller = makeScroller();
    restoreScroll(scroller, document.createElement("div"), 300);
    raf.frame();
    expect(scroller.scrollTop).toBe(0);

    reachable = 100;
    layOut();
    expect(scroller.scrollTop).toBe(100);

    reachable = 900;
    layOut();
    expect(scroller.scrollTop).toBe(300);
  });

  it("gives up once the user does something", () => {
    const scroller = makeScroller();
    const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
    restoreScroll(scroller, document.createElement("div"), 300);
    raf.frame();
    window.dispatchEvent(new Event("wheel"));
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("leaves a page that something else scrolled meanwhile", () => {
    const scroller = makeScroller();
    restoreScroll(scroller, document.createElement("div"), 300);
    raf.frame();
    reachable = 900;
    scroller.scrollTop = 40;
    layOut();
    expect(scroller.scrollTop).toBe(40);
  });

  it("gives up on a position the content never grows to reach", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
      restoreScroll(makeScroller(), document.createElement("div"), 300);
      raf.frame();
      vi.advanceTimersByTime(2999);
      expect(disconnect).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does nothing once stopped before its first frame", () => {
    const scroller = makeScroller();
    reachable = 900;
    restoreScroll(scroller, document.createElement("div"), 300)();
    raf.frame();
    expect(scroller.scrollTop).toBe(0);
  });
});
