import { beforeEach, describe, expect, it, vi } from "vitest";

const compile = vi.fn();
const renderSvg = vi.fn();
// DOMPurify does not run faithfully under happy-dom (it leaves <script> intact
// and drops the <svg> wrapper), so we can't assert real stripping here;
// d2Render.purify.test.ts runs the real one under jsdom. Instead we mock it as a
// pass-through that returns a fragment and marks its root, and assert renderD2
// routes the rendered SVG through it with the foreignObject-forbidding config
// before returning/caching.
const sanitize = vi.fn((svg: string, _opts?: Record<string, unknown>) => {
  const fragment = document.createDocumentFragment();
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = parsed.documentElement.cloneNode(true) as Element;
  root.setAttribute("data-clean", "");
  fragment.appendChild(root);
  return fragment as DocumentFragment | null;
});
const SANITIZE_OPTIONS = {
  FORBID_TAGS: ["foreignObject", "a", "animateMotion"],
  RETURN_DOM_FRAGMENT: true,
};

vi.mock("@d2lang/d2", () => ({
  D2: class {
    compile = (...args: unknown[]) => compile(...args);
    render = (...args: unknown[]) => renderSvg(...args);
  },
}));

vi.mock("dompurify", () => ({
  default: {
    sanitize: (svg: string, opts?: Record<string, unknown>) => sanitize(svg, opts),
  },
}));

import { renderD2 } from "./d2Render";
import { RENDER_CACHE_LIMIT } from "./renderCache";

describe("renderD2", () => {
  beforeEach(() => {
    compile.mockReset();
    renderSvg.mockReset();
    sanitize.mockClear();
    compile.mockResolvedValue({ diagram: {}, renderOptions: {} });
  });

  it("sanitizes the rendered SVG (forbidding foreignObject) before returning it", async () => {
    renderSvg.mockResolvedValue("<svg><script>x</script></svg>");
    const out = await renderD2("wire-key", false);
    expect(sanitize).toHaveBeenCalledWith("<svg><script>x</script></svg>", SANITIZE_OPTIONS);
    expect(out).toContain("data-clean");
  });

  it("rejects when the sanitizer returns no diagram", async () => {
    renderSvg.mockResolvedValue("<p>not a diagram</p>");
    sanitize.mockReturnValueOnce(document.createDocumentFragment());
    await expect(renderD2("no-svg-key", false)).rejects.toThrow("no svg");
    // DOMPurify returns null for markup it cannot parse.
    sanitize.mockReturnValueOnce(null);
    await expect(renderD2("unparsed-key", false)).rejects.toThrow("no svg");
  });

  // A shape's `link` renders as an SVG anchor that no link component sees, so
  // a click would navigate the webview itself to it, with no prompt.
  it("forbids the anchor a shape's link renders as", async () => {
    const linked =
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><a xlink:href="https://attacker.example"><text>x</text></a></svg>';
    renderSvg.mockResolvedValue(linked);
    await renderD2("x: { link: https://attacker.example }", false);
    expect(sanitize).toHaveBeenCalledWith(linked, SANITIZE_OPTIONS);
  });

  // A document's animate-duration makes D2 build tween frames for every step,
  // which only a multi-board render would show.
  it("compiles with animation tweens turned off", async () => {
    renderSvg.mockResolvedValue("<svg></svg>");
    await renderD2("tween-key", false);
    expect(compile).toHaveBeenCalledWith(
      "tween-key",
      expect.objectContaining({ animateDuration: 0 }),
    );
  });

  it("serves an unchanged (source, theme) from cache without recompiling", async () => {
    renderSvg.mockResolvedValue("<svg></svg>");
    await renderD2("cache-key", false);
    await renderD2("cache-key", false);
    expect(compile).toHaveBeenCalledTimes(1);
  });

  it("recompiles when the theme changes for the same source", async () => {
    renderSvg.mockResolvedValue("<svg></svg>");
    await renderD2("theme-key", false);
    await renderD2("theme-key", true);
    expect(compile).toHaveBeenCalledTimes(2);
  });

  it("does not cache a failed render, so it can be retried", async () => {
    renderSvg.mockRejectedValueOnce(new Error("boom"));
    renderSvg.mockResolvedValueOnce("<svg></svg>");
    await expect(renderD2("retry-key", false)).rejects.toThrow("boom");
    await expect(renderD2("retry-key", false)).resolves.toContain("data-clean");
    expect(compile).toHaveBeenCalledTimes(2);
  });

  it("a failed render evicted from the LRU does not delete a newer promise under its key", async () => {
    renderSvg.mockResolvedValue("<svg></svg>");
    let rejectFirst: (reason: unknown) => void = () => {};
    compile.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirst = reject;
        }),
    );
    const first = renderD2("dup-key", false);
    await vi.waitFor(() => expect(compile).toHaveBeenCalledTimes(1));
    // These synchronous cache.set calls push "dup-key" out of the LRU while
    // its render is still in flight.
    for (let i = 0; i < RENDER_CACHE_LIMIT; i++) {
      await renderD2(`dup-fill-${i}`, false);
    }
    // Miss (the key was evicted): a second, healthy promise is cached.
    const second = renderD2("dup-key", false);
    rejectFirst(new Error("stale failure"));
    await expect(first).rejects.toThrow("stale failure");
    await expect(second).resolves.toContain("data-clean");
    const settled = compile.mock.calls.length;
    // The healthy promise must have survived the failed one's eviction.
    await renderD2("dup-key", false);
    expect(compile).toHaveBeenCalledTimes(settled);
  });

  it("evicts the least recently used entry past the cache limit", async () => {
    renderSvg.mockResolvedValue("<svg></svg>");
    for (let i = 0; i < RENDER_CACHE_LIMIT; i++) {
      await renderD2(`evict-${i}`, false);
    }
    const cold = compile.mock.calls.length;
    // evict-0 is the oldest; one more distinct source pushes it out, so
    // re-requesting it recompiles while a fresher entry still hits.
    await renderD2("evict-overflow", false);
    await renderD2("evict-overflow", false);
    expect(compile).toHaveBeenCalledTimes(cold + 1);
    await renderD2("evict-0", false);
    expect(compile).toHaveBeenCalledTimes(cold + 2);
  });
});
