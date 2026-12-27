import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentViewExports } from "@/lib/plugins/types";
import { mountDocumentBody } from "@/test/mountDocumentBody";
import { embedImage } from "./localAssets";
import { prepareContent } from "./prepareContent";
import { buildViewBoard, buildViewPage } from "./viewExport";

const HOME = "/home/someone/vault";

// Every way the page names a local file, as the viewer renders it, in both
// spellings of the asset protocol (WebView2 and Android serve it over http).
function page(asset: string): string {
  const url = (file: string) => `${asset}${encodeURIComponent(`${HOME}/${file}`)}`;
  return (
    `<img src="${url("picture.png")}" alt="A picture">` +
    `<img src="${url("un named.png")}" alt="">` +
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

// A plugin's view that exports just what it drew.
const viewExports: DocumentViewExports = {
  page: ({ copy }) => copy,
  board: ({ copy }) => ({
    width: 200,
    height: 100,
    edges: "",
    boxes: [
      {
        kind: "card",
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        borderColor: "#000",
        background: "#fff",
        content: copy,
      },
    ],
  }),
};

function drawnView(html: string): HTMLElement {
  const live = document.createElement("div");
  live.innerHTML = html;
  document.body.append(live);
  return live;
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
  ["a plugin view's page", async (html) => buildViewPage(viewExports, drawnView(html), "html")],
  [
    "a plugin view's PDF",
    async (html) =>
      (await buildViewBoard(viewExports, drawnView(html)))?.boxes[0].content?.innerHTML,
  ],
];

const BYTES = new Uint8Array([1, 2, 3]);

// WebView2 and Android fetch the file; elsewhere the backend reads it.
const READS: [string, { fetched: () => Promise<unknown>; read: () => Promise<unknown> }][] = [
  [
    "can be read",
    {
      fetched: async () => ({
        ok: true,
        headers: new Headers({ "content-length": "3" }),
        arrayBuffer: async () => BYTES.buffer,
        blob: async () => new Blob([BYTES], { type: "image/png" }),
      }),
      read: async () => BYTES.buffer,
    },
  ],
  [
    "are missing",
    {
      fetched: async () => ({ ok: false, headers: new Headers(), blob: async () => new Blob() }),
      read: () => Promise.reject("path is outside the allowed workspaces and files"),
    },
  ],
  [
    "cannot be reached",
    {
      fetched: () => Promise.reject(new TypeError("Load failed")),
      read: () => Promise.reject(new Error("IPC")),
    },
  ],
];

beforeEach(() => {
  vi.mocked(invoke).mockReset();
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe.each(EXPORTS)("%s", (_name, build) => {
  describe.each(["asset://localhost/", "http://asset.localhost/", "https://asset.localhost/"])(
    "over %s",
    (asset) => {
      it.each(READS)("holds no local path when the files %s", async (_how, { fetched, read }) => {
        vi.stubGlobal("fetch", vi.fn(fetched));
        vi.mocked(invoke).mockImplementation(read);

        const html = await build(page(asset));

        expect(html).toContain("Note</a>");
        expect(html).not.toMatch(/asset:|asset\.localhost|someone/);
      });

      it.each(READS.slice(1))(
        "names the images whose files %s, and packs nothing",
        async (_how, { fetched, read }) => {
          vi.stubGlobal("fetch", vi.fn(fetched));
          vi.mocked(invoke).mockImplementation(read);

          const html = await build(page(asset));

          expect(html).toContain('<img alt="A picture">');
          expect(html).toContain('<img alt="un named.png">');
          expect(html).not.toContain("data:");
          expect(html).not.toContain("<image");
        },
      );

      it("packs the images it can read", async () => {
        vi.stubGlobal("fetch", vi.fn(READS[0][1].fetched));
        vi.mocked(invoke).mockImplementation(READS[0][1].read);

        expect(await build(page(asset))).toContain("data:image/png;base64,AQID");
      });
    },
  );
});

describe("an asset: URL", () => {
  it("is never fetched, which the content policy refuses, but read by the backend", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.mocked(invoke).mockResolvedValue(BYTES.buffer);
    const el = document.createElement("img");

    const url = `asset://localhost/${encodeURIComponent("/ws/a #1 100%.svg")}`;
    expect(await embedImage({ el, attr: "src", url })).toBe(true);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith("read_media_file", {
      path: "/ws/a #1 100%.svg",
      limit: undefined,
    });
    expect(el.getAttribute("src")).toBe("data:image/svg+xml;base64,AQID");
  });
});
