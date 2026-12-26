import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocumentViewExports, DocumentViewSnapshot } from "@/lib/plugins/types";
import { deferred } from "@/test/deferred";
import { buildViewBoard, buildViewPage } from "./viewExport";

// The preparation both canvas exports share is covered with them, in
// src/lib/canvas/exportDoc.test.ts and exportModel.test.ts.

afterEach(() => vi.unstubAllGlobals());

function exportsOf(over: Partial<DocumentViewExports>): DocumentViewExports {
  return { page: () => null, board: () => null, ...over };
}

function drawn(html: string): HTMLElement {
  const live = document.createElement("div");
  live.innerHTML = html;
  return live;
}

const boardOf = (content?: HTMLElement) => ({
  width: 10,
  height: 10,
  edges: "<svg/>",
  boxes: [
    {
      kind: "card" as const,
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      borderColor: "#000000",
      background: "#ffffff",
      content,
    },
  ],
});

describe("buildViewPage", () => {
  it("leaves the view on screen as it was, whatever the plugin does to its copy", async () => {
    const live = drawn('<p>one</p><input type="checkbox">');
    const before = live.innerHTML;
    const page = ({ copy }: DocumentViewSnapshot) => {
      copy.querySelector("p")?.remove();
      return copy;
    };
    expect(await buildViewPage(exportsOf({ page }), live, "html")).toBe(
      '<div><input type="checkbox" disabled=""></div>',
    );
    expect(live.innerHTML).toBe(before);
  });

  it("exports the document as it was when the export started", async () => {
    const image = deferred<{ blob: () => Promise<Blob> }>();
    vi.stubGlobal("fetch", () => image.promise);
    const live = drawn('<p>then</p><img src="http://asset.localhost/a.png">');
    const pending = buildViewPage(exportsOf({ page: ({ copy }) => copy }), live, "html");
    live.innerHTML = "<p>now</p>";
    image.resolve({ blob: async () => new Blob(["x"]) });
    expect(await pending).toContain("<p>then</p>");
  });

  it("refuses the view itself as the page, which the export would then change", async () => {
    const live = drawn("<p>one</p>");
    await expect(buildViewPage(exportsOf({ page: (v) => v.live }), live, "html")).rejects.toThrow(
      "not the view on screen",
    );
  });

  it("refuses a page that is not an element rather than write it as text", async () => {
    const page = (() => "<p>markup</p>") as unknown as DocumentViewExports["page"];
    await expect(buildViewPage(exportsOf({ page }), drawn(""), "html")).rejects.toThrow(
      "must return an element",
    );
  });
});

describe("buildViewBoard", () => {
  it.each([
    ["nothing", undefined],
    ["a promise", Promise.resolve(null)],
  ])("refuses %s in place of a board", async (_what, returned) => {
    const board = (() => returned) as unknown as DocumentViewExports["board"];
    await expect(buildViewBoard(exportsOf({ board }), drawn(""))).rejects.toThrow(
      "must return a board",
    );
  });

  it("passes a box without content through", async () => {
    const board = boardOf();
    expect(await buildViewBoard(exportsOf({ board: () => board }), drawn(""))).toBe(board);
  });

  it("refuses a view that failed to render", async () => {
    const live = drawn('<p data-render-error="">Not shown.</p>');
    const board = vi.fn();
    await expect(buildViewBoard(exportsOf({ board }), live)).rejects.toThrow("Not shown.");
    expect(board).not.toHaveBeenCalled();
  });
});
