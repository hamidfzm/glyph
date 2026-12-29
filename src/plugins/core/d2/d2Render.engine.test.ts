// @vitest-environment jsdom
// The real D2 engine and the real DOMPurify (which needs jsdom's parser).
import { D2 } from "@d2lang/d2";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderD2 } from "./d2Render";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("renderD2 with the real engine", () => {
  it("builds no tween frames for a document's animate-duration", async () => {
    const compile = vi.spyOn(D2.prototype, "compile");
    const steps = Array.from(
      { length: 6 },
      (_, i) => `  s${i}: { a.width: ${100 + i * 40}; a.style.fill: red }`,
    ).join("\n");
    await renderD2(
      `vars: { d2-config: { animate-duration: 600000 } }\na\nsteps: {\n${steps}\n}`,
      false,
    );
    // 1.7 MB of diagram without the override.
    const result = await compile.mock.results[0].value;
    expect(JSON.stringify(result.diagram).length).toBeLessThan(100_000);
  });

  it("draws no progress bar for a document's animate-interval", async () => {
    const svg = await renderD2("vars: { d2-config: { animate-interval: 1000 } }\na -> b", false);
    expect(svg).toContain("<svg");
    expect(svg).not.toContain("@keyframes");
  });

  it("strips animateMotion, foreignObject and anchors and keeps the labels", async () => {
    vi.spyOn(D2.prototype, "render").mockResolvedValueOnce(
      '<svg xmlns="http://www.w3.org/2000/svg"><g><path id="p" d="M0 0L9 9"/>' +
        '<image href="x.svg"><animateMotion dur="1s"><mpath href="#p"/></animateMotion></image>' +
        '<a href="https://example.com"><text>linked</text></a>' +
        "<foreignObject><div>html</div></foreignObject></g></svg>",
    );
    const svg = await renderD2("x -> y", true);
    expect(svg).not.toMatch(/animateMotion|<a|foreignObject/i);
    expect(svg).toContain("<text>linked</text>");
  });
});
