import { afterEach, describe, expect, it, vi } from "vitest";
import { mediaSrc, resolveAssetRef } from "./resolveAssetRef";

// convertFileSrc is mocked globally in src/test/setup.ts to
// `asset://localhost/<path>`.

describe("mediaSrc", () => {
  const local = resolveAssetRef("clip.mp4", "/ws/doc.md");

  afterEach(() => vi.unstubAllGlobals());

  it("adds the window's media key to a local file's URL", () => {
    vi.stubGlobal("__GLYPH_MEDIA_KEY__", "c0ffee");
    expect(mediaSrc(local)).toBe("asset://localhost//ws/clip.mp4?key=c0ffee");
  });

  it("leaves a local file's URL as it is where no key is injected", () => {
    expect(mediaSrc(local)).toBe("asset://localhost//ws/clip.mp4");
  });

  it("never gives the key to a remote server or to a refused reference", () => {
    vi.stubGlobal("__GLYPH_MEDIA_KEY__", "c0ffee");
    const remote = resolveAssetRef("https://example.com/clip.mp4", "/ws/doc.md");
    expect(mediaSrc(remote)).toBe("https://example.com/clip.mp4");
    expect(mediaSrc(resolveAssetRef("../clip.mp4", "/ws/doc.md", "/ws"))).toBeUndefined();
  });
});

describe("resolveAssetRef", () => {
  it("resolves nothing when src is missing", () => {
    expect(resolveAssetRef(undefined, "/ws/doc.md")).toEqual({ src: undefined, path: undefined });
  });

  it("passes remote URLs through untouched, with no local path", () => {
    expect(resolveAssetRef("https://example.com/x.png", "/ws/doc.md")).toEqual({
      src: "https://example.com/x.png",
      path: undefined,
    });
  });

  it("passes data URIs through untouched", () => {
    expect(resolveAssetRef("data:image/png;base64,AAAA", "/ws/doc.md").src).toMatch(
      /^data:image\/png/,
    );
  });

  it("leaves the src alone when no file path is known", () => {
    expect(resolveAssetRef("cover.png", undefined).src).toBe("cover.png");
  });

  it("resolves a relative path against the document directory", () => {
    expect(resolveAssetRef("img/cover.png", "/ws/notes/doc.md")).toEqual({
      src: "asset://localhost//ws/notes/img/cover.png",
      path: "/ws/notes/img/cover.png",
    });
  });

  it("resolves a ../ path up the tree", () => {
    expect(resolveAssetRef("../assets/cover.png", "/ws/notes/doc.md").src).toBe(
      "asset://localhost//ws/assets/cover.png",
    );
  });

  it("strips a Windows verbatim prefix from the resolved path", () => {
    const out = decodeURIComponent(
      resolveAssetRef("./diagram.svg", "\\\\?\\C:\\ws\\notes\\doc.md").src ?? "",
    );
    expect(out).not.toContain("\\\\?\\");
    expect(out).toContain("C:\\ws\\notes\\diagram.svg");
  });

  it("resolves an in-root image when a workspace root is set", () => {
    expect(resolveAssetRef("../assets/cover.png", "/ws/notes/doc.md", "/ws").src).toBe(
      "asset://localhost//ws/assets/cover.png",
    );
  });

  it.each([
    "/home/someone/notes/doc.md",
    "/home/some\\one/notes/doc.md",
    "/home/someone/notes/own\\name.md",
    "C:\\Users\\Some.One\\notes\\doc.md",
  ])(
    "refuses a reference to a folder %s sits in, whose name is not the document's to give",
    (doc) => {
      for (const ref of [".", "./", "..", "../", "../..", "#", "#x"]) {
        expect(resolveAssetRef(ref, doc), ref).toEqual({ src: undefined, path: undefined });
      }
      expect(resolveAssetRef("../cover.png", doc).path).toMatch(/cover\.png$/);
    },
  );

  it("refuses an image that escapes the workspace root", () => {
    expect(resolveAssetRef("../../secret/cover.png", "/ws/notes/doc.md", "/ws")).toEqual({
      src: undefined,
      path: undefined,
    });
  });
});
