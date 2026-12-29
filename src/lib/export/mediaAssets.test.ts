import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageExportMedia } from "./mediaAssets";

const MB = 1024 * 1024;

function mockFetch(bytes: number, declared: number | null = bytes) {
  const headers = new Headers(declared === null ? {} : { "content-length": String(declared) });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      headers,
      arrayBuffer: async () => new ArrayBuffer(bytes),
    })),
  );
}

/** The backend's answer for an `asset:` URL, which refuses a file over the room it is given. */
function mockRead(bytes: number) {
  vi.mocked(invoke).mockImplementation(async (_command, args) => {
    const { limit } = args as { limit: number };
    if (bytes > limit) throw "File is too large to open";
    return new ArrayBuffer(bytes);
  });
}

function body(html: string): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = html;
  return el;
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("packageExportMedia", () => {
  it("degrades a local video to a poster frame and a link", async () => {
    const el = body(
      '<video src="asset://localhost/notes/clip.mp4" poster="asset://localhost/notes/cover.png"' +
        ' data-media-path="/notes/clip.mp4"></video>',
    );

    const packaged = await packageExportMedia(el, 0);

    expect(packaged).toEqual([]);
    expect(el.querySelector("video")).toBeNull();
    // Named, not linked: the export does not carry the file.
    expect(el.textContent).toBe("clip.mp4");
    expect(el.querySelector("a")).toBeNull();
    // The poster is its own paragraph: the PDF walker only embeds an image
    // that is a paragraph's sole child.
    const frame = el.querySelector("p > img");
    expect(frame?.getAttribute("src")).toBe("asset://localhost/notes/cover.png");
    expect(frame?.closest("a")).toBeNull();
  });

  it("names the link after the file when there is no poster", async () => {
    const el = body(
      '<audio src="asset://localhost/notes/memo.mp3" data-media-path="/notes/memo.mp3"></audio>',
    );

    await packageExportMedia(el, 0);

    expect(el.textContent).toBe("memo.mp3");
    expect(el.querySelector("img")).toBeNull();
  });

  it("falls back for a remote source and never fetches it", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const el = body('<video src="https://example.com/clip.mp4"></video>');

    const packaged = await packageExportMedia(el, 50 * MB);

    expect(packaged).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(el.textContent).toBe("https://example.com/clip.mp4");
  });

  it("packages a local file under the limit and points the element at it", async () => {
    mockRead(2 * MB);
    const el = body(
      '<video src="asset://localhost/notes/clip.mp4" poster="asset://localhost/notes/cover.png"' +
        ' data-media-path="/notes/clip.mp4"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    expect(packaged).toHaveLength(1);
    expect(packaged[0].mediaType).toBe("video/mp4");
    expect(packaged[0].bytes.byteLength).toBe(2 * MB);
    const video = el.querySelector("video");
    expect(video?.getAttribute("src")).toBe(packaged[0].href);
    // Left for the image pass, which inlines it like any other image.
    expect(video?.getAttribute("poster")).toBe("asset://localhost/notes/cover.png");
  });

  it("keeps no remote poster on a packaged player", async () => {
    mockRead(MB);
    const el = body(
      '<video src="asset://localhost/notes/clip.mp4" poster="https://example.com/cover.png"' +
        ' data-media-path="/notes/clip.mp4"></video>',
    );

    await packageExportMedia(el, 10 * MB);

    // A reader would contact its host as soon as the book opens.
    expect(el.querySelector("video")?.hasAttribute("poster")).toBe(false);
  });

  it("names the source that can play while the player's own file is still being checked", async () => {
    const el = body(
      '<video data-media-path="/notes/clip.mp4">' +
        '<source src="asset://localhost/notes/clip.webm" data-media-path="/notes/clip.webm"></video>',
    );

    await packageExportMedia(el, 0);

    expect(el.textContent).toBe("clip.webm");
  });

  it("refuses a file over the limit before reading its body", async () => {
    mockFetch(0, 40 * MB);
    const el = body(
      '<video src="http://asset.localhost/notes/big.mp4" data-media-path="/notes/big.mp4"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    expect(packaged).toEqual([]);
    expect(el.textContent).toBe("big.mp4");
  });

  it("refuses a body of undeclared length without reading it", async () => {
    const arrayBuffer = vi.fn(async () => new ArrayBuffer(20 * MB));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, headers: new Headers({}), arrayBuffer })),
    );
    const el = body(
      '<video src="http://asset.localhost/notes/big.mp4" data-media-path="/notes/big.mp4"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    expect(packaged).toEqual([]);
    // Buffering first would let a file of any size exhaust memory before the
    // size check could refuse it.
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it("packages the first source child when the element carries no src", async () => {
    mockRead(MB);
    const el = body(
      '<video><source src="asset://localhost/notes/clip.webm" data-media-path="/notes/clip.webm"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    expect(packaged[0].mediaType).toBe("video/webm");
    // The child would still point at an asset: URL the container cannot resolve.
    expect(el.querySelector("source")).toBeNull();
    expect(el.querySelector("video")?.getAttribute("src")).toBe(packaged[0].href);
  });

  it("names a source child when the element itself has no src", async () => {
    const el = body(
      '<video><source src="asset://localhost/notes/clip.webm" data-media-path="/notes/clip.webm"></video>',
    );

    await packageExportMedia(el, 0);

    expect(el.textContent).toBe("clip.webm");
  });

  it("asks the backend for no more than the room left, and falls back when it refuses", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    mockRead(6 * MB);
    const el = body(
      '<video src="asset://localhost/notes/one.mp4" data-media-path="/notes/one.mp4"></video>' +
        '<audio src="asset://localhost/notes/two.mp3" data-media-path="/notes/two.mp3"></audio>',
    );

    await packageExportMedia(el, 10 * MB);

    expect(vi.mocked(invoke).mock.calls).toEqual([
      ["read_media_file", { path: "notes/one.mp4", limit: 10 * MB }],
      ["read_media_file", { path: "notes/two.mp3", limit: 4 * MB }],
    ]);
    // The content policy refuses it, so the page never tries.
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(el.textContent).toBe("two.mp3");
  });

  it("refuses a file that grew over the room left while the backend read it", async () => {
    vi.mocked(invoke).mockResolvedValue(new ArrayBuffer(20));
    const el = body(
      '<audio src="asset://localhost/notes/two.mp3" data-media-path="/notes/two.mp3"></audio>',
    );

    expect(await packageExportMedia(el.cloneNode(true) as HTMLElement, 20)).toHaveLength(1);
    expect(await packageExportMedia(el, 19)).toEqual([]);
    expect(el.textContent).toBe("two.mp3");
  });

  it("falls back when the asset read fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, headers: new Headers() })),
    );
    const el = body(
      '<video src="http://asset.localhost/notes/clip.mp4" data-media-path="/notes/clip.mp4"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    expect(packaged).toEqual([]);
    expect(el.textContent).toBe("clip.mp4");
  });

  it("falls back for a container it cannot declare a media type for", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const el = body(
      '<video src="asset://localhost/notes/clip.mkv" data-media-path="/notes/clip.mkv"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    expect(packaged).toEqual([]);
    // An EPUB manifest entry needs a media type, so it is never read at all.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("falls back when the read throws, rather than aborting the export", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network");
      }),
    );
    const el = body(
      '<video src="http://asset.localhost/notes/clip.mp4" data-media-path="/notes/clip.mp4"></video>',
    );

    await expect(packageExportMedia(el, 10 * MB)).resolves.toEqual([]);
    expect(el.textContent).toBe("clip.mp4");
  });

  it("packages a file once when two elements play it", async () => {
    mockFetch(MB);
    const el = body(
      '<video src="asset://localhost/notes/clip.mp4" data-media-path="/notes/clip.mp4"></video>' +
        '<video src="asset://localhost/notes/clip.mp4" data-media-path="/notes/clip.mp4"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    expect(packaged).toHaveLength(1);
    const players = el.querySelectorAll("video");
    expect(players[0].getAttribute("src")).toBe(packaged[0].href);
    expect(players[1].getAttribute("src")).toBe(packaged[0].href);
  });

  it("spends the limit as a whole-container budget, not per file", async () => {
    mockRead(6 * MB);
    const el = body(
      '<video src="asset://localhost/notes/one.mp4" data-media-path="/notes/one.mp4"></video>' +
        '<video src="asset://localhost/notes/two.mp4" data-media-path="/notes/two.mp4"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    // The second file fits the per-file limit but not what is left of it.
    expect(packaged).toHaveLength(1);
    expect(el.querySelectorAll("video")).toHaveLength(1);
    expect(el.textContent).toBe("two.mp4");
  });

  it("encodes the href while the zip entry keeps the file name", async () => {
    mockRead(MB);
    const el = body(
      '<video src="asset://localhost/notes/clip%20%232.mp4" data-media-path="/notes/clip #2.mp4"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    // A raw space or # in the reference would truncate or invalidate it.
    expect(packaged[0].zipPath).toBe("media/0-clip #2.mp4");
    expect(packaged[0].href).toBe("media/0-clip%20%232.mp4");
    expect(el.querySelector("video")?.getAttribute("src")).toBe(packaged[0].href);
  });

  it.each([
    ["packaged", 100],
    ["named", 0],
  ])("keeps the media key out of the output of a %s file", async (_how, limit) => {
    mockRead(10);
    const el = body(
      '<video src="asset://localhost/notes/clip.mp4?key=c0ffee" data-media-path="/notes/clip.mp4"></video>',
    );

    await packageExportMedia(el, limit);

    expect(el.innerHTML).toContain("clip.mp4");
    expect(el.innerHTML).not.toContain("c0ffee");
    // The backend is asked for the file's own path, without the key.
    const read = ["read_media_file", { path: "notes/clip.mp4", limit }];
    expect(vi.mocked(invoke).mock.calls).toEqual(limit ? [read] : []);
  });

  it("drops an orphan <source> so its asset URL cannot leak the local path", async () => {
    const el = body(
      '<p><source src="asset://localhost/notes/clip.mp4" data-media-path="/notes/clip.mp4"></p>',
    );

    await packageExportMedia(el, 0);

    expect(el.querySelector("source")).toBeNull();
    expect(el.innerHTML).not.toContain("asset://localhost");
  });

  it("removes a media element that names no file at all", async () => {
    const el = body("<video></video>");

    await packageExportMedia(el, 10 * MB);

    expect(el.querySelector("video")).toBeNull();
    expect(el.querySelector("p")).toBeNull();
  });

  it("names a remote source by its full URL, which a reader can still copy", async () => {
    const el = body('<video src="https://example.com/clips/clip.mp4"></video>');

    await packageExportMedia(el, 0);

    // Never a link: an exported file is opened outside the app, so it carries
    // no href the document controls.
    expect(el.querySelector("a")).toBeNull();
    expect(el.querySelector("em")?.textContent).toBe("https://example.com/clips/clip.mp4");
  });

  it("emphasises the name so it does not read as prose", async () => {
    const el = body(
      '<video src="asset://localhost/notes/clip.mp4" data-media-path="/notes/clip.mp4"></video>',
    );

    await packageExportMedia(el, 0);

    expect(el.innerHTML).toContain('<p class="markdown-media-fallback"><em>clip.mp4</em></p>');
  });

  it("names the file in the poster alt even when the label is a long URL", async () => {
    const el = body(
      '<video src="https://cdn.example.com/a/b/clip.mp4" poster="cover.png"></video>',
    );

    await packageExportMedia(el, 0);

    expect(el.querySelector("img")?.getAttribute("alt")).toBe("clip.mp4");
  });

  it("falls back to the label for a poster alt when the URL has no file name", async () => {
    const el = body('<video src="https://example.com/stream/" poster="cover.png"></video>');

    await packageExportMedia(el, 0);

    // An empty alt would leave the poster unannounced to a screen reader.
    expect(el.querySelector("img")?.getAttribute("alt")).toBe("https://example.com/stream/");
  });

  it("refuses a body that outgrew the length it declared", async () => {
    mockFetch(20 * MB, MB);
    const el = body(
      '<video src="http://asset.localhost/notes/big.mp4" data-media-path="/notes/big.mp4"></video>',
    );

    const packaged = await packageExportMedia(el, 10 * MB);

    // The header is the file server talking, not a promise; the bytes decide.
    expect(packaged).toEqual([]);
    expect(el.textContent).toBe("big.mp4");
  });
});
