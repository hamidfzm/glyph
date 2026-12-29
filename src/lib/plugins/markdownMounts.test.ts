import { afterEach, describe, expect, it } from "vitest";
import type { Disposer } from "./disposer";
import { type MarkdownMount, markdownMounts, mountMarkdown } from "./markdownMounts";

const disposers: Disposer[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

function mount(el: HTMLElement, markdown = "# Hi", filePath?: string) {
  const dispose = mountMarkdown({ el, markdown, filePath });
  disposers.push(dispose);
  return dispose;
}

describe("mountMarkdown", () => {
  it("lists a mount until it is disposed", () => {
    const el = document.createElement("div");
    const dispose = mount(el, "# Hi", "/p/a.md");
    expect(markdownMounts.list()).toEqual([
      { key: expect.any(String), el, markdown: "# Hi", filePath: "/p/a.md" },
    ]);
    dispose();
    expect(markdownMounts.list()).toEqual([]);
  });

  it("keeps an element's key across a remount, and gives every element its own", () => {
    const el = document.createElement("div");
    const dispose = mount(el, "one");
    const [{ key }] = markdownMounts.list();
    dispose();
    mount(el, "two");
    mount(document.createElement("div"));
    expect(markdownMounts.list().map((entry) => entry.key === key)).toEqual([true, false]);
  });

  it("refuses an element in use, and a disposer run twice does not release it", () => {
    const el = document.createElement("div");
    const stale = mount(el, "one");
    stale();
    mount(el, "two");
    stale();
    expect(() => mount(el, "three")).toThrow("already holds");
    expect(markdownMounts.list().map((entry) => entry.markdown)).toEqual(["two"]);
  });

  it.each([
    ["something that is not an element", { el: {}, markdown: "" }],
    ["markdown that is not a string", { el: document.createElement("div"), markdown: 7 }],
    [
      "a task handler that is not a function",
      { el: document.createElement("div"), markdown: "", onTaskToggle: true },
    ],
    [
      "a path that is not a string",
      { el: document.createElement("div"), markdown: "", filePath: 7 },
    ],
  ])("refuses %s", (_, bad) => {
    expect(() => mountMarkdown(bad as unknown as MarkdownMount)).toThrow();
    expect(markdownMounts.list()).toEqual([]);
  });
});
