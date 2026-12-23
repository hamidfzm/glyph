import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCanvasBoardHtml, buildCanvasDocumentHtml } from "@/lib/canvas/exportDoc";
import { buildCanvasBoardModel } from "@/lib/canvas/exportModel";
import { mountDocumentBody } from "@/test/mountDocumentBody";
import { prepareContent } from "./prepareContent";

const HOME = "/home/someone/vault";

// Every way the page names a local file, as the viewer renders it, in both
// spellings of the asset protocol (WebView2 and Android serve it over http).
function page(asset: string): string {
  const url = (file: string) => `${asset}${encodeURIComponent(`${HOME}/${file}`)}`;
  return (
    `<img src="${url("picture.png")}" alt="A picture">` +
    `<svg><image href="${url("icon.png")}"></image></svg>` +
    `<video src="${url("clip.mp4")}" poster="${url("cover.png")}" data-media-path="${HOME}/clip.mp4"></video>` +
    `<video poster="${url("cover.png")}"><source src="${url("two.mp4")}" data-media-path="${HOME}/two.mp4"></video>` +
    // The player's own file is still waiting for the backend; its source is not.
    `<video data-media-path="${HOME}/three.mp4"><source src="${url("three.webm")}" data-media-path="${HOME}/three.webm"></video>` +
    `<audio src="${url("talk.mp3")}" data-media-path="${HOME}/talk.mp3"></audio>` +
    `<a class="wikilink" href="#" data-wikilink="Note" data-wikilink-path="${HOME}/Note.md">Note</a>` +
    `<div data-embed-target="Note" data-embed-path="${HOME}/Note.md">embedded</div>`
  );
}

function mountCard(html: string): void {
  const world = document.createElement("div");
  world.className = "glyph-canvas-world";
  world.innerHTML = `<div class="glyph-canvas-node"><div class="glyph-canvas-node-text">${html}</div></div>`;
  document.body.append(world);
}

const EXPORTS: [string, (html: string) => Promise<string | null | undefined>][] = [
  [
    "a document",
    async (html) => {
      mountDocumentBody(html);
      return (await prepareContent({ entries: [], includeToc: false }))?.html;
    },
  ],
  [
    "a document that may package media",
    async (html) => {
      mountDocumentBody(html);
      return (await prepareContent({ entries: [], includeToc: false, mediaLimit: 1024 }))?.html;
    },
  ],
  [
    "a document's PDF",
    async (html) => {
      mountDocumentBody(html);
      return (await prepareContent({ entries: [], includeToc: false, pdf: true }))?.html;
    },
  ],
  [
    "a canvas board",
    async (html) => {
      mountCard(html);
      return buildCanvasBoardHtml();
    },
  ],
  [
    "a canvas document",
    async (html) => {
      mountCard(html);
      return buildCanvasDocumentHtml();
    },
  ],
  [
    "a canvas PDF",
    async (html) => {
      mountCard(html);
      return (await buildCanvasBoardModel())?.cards[0].html;
    },
  ],
];

const READS: [string, () => Promise<unknown>][] = [
  [
    "can be read",
    async () => ({
      ok: true,
      headers: new Headers({ "content-length": "3" }),
      arrayBuffer: async () => new ArrayBuffer(3),
      blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
    }),
  ],
  [
    "are missing",
    async () => ({ ok: false, headers: new Headers(), blob: async () => new Blob() }),
  ],
  ["are refused by the content policy", () => Promise.reject(new TypeError("Load failed"))],
];

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe.each(EXPORTS)("%s", (_name, build) => {
  describe.each(["asset://localhost/", "http://asset.localhost/"])("over %s", (asset) => {
    it.each(READS)("holds no local path when the files %s", async (_how, read) => {
      vi.stubGlobal("fetch", vi.fn(read));

      const html = await build(page(asset));

      expect(html).toContain("Note</a>");
      expect(html).not.toMatch(/asset:|asset\.localhost|someone/);
    });
  });
});
