import pdfMake from "pdfmake/build/pdfmake";
import { afterEach, describe, expect, it, vi } from "vitest";
import { robotoFace } from "@/test/robotoVfs";
import { loadRobotoVfs } from "./pdfFonts";

// A TrueType header and nothing else.
const FONT = new Uint8Array([0, 1, 0, 0, 0, 0]);
const fontResponse = () => new Response(FONT);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadRobotoVfs", () => {
  it("supplies every file pdfmake's default Roboto family names", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => fontResponse()),
    );
    const vfs = await loadRobotoVfs();
    expect(Object.keys(vfs).sort()).toEqual(Object.values(pdfMake.fonts.Roboto).sort());
    expect(vfs["Roboto-Regular.ttf"]).toEqual({ data: FONT });
  });

  it("accepts the Roboto files pdfmake ships", async () => {
    const face = (url: string) => robotoFace(url.slice(url.lastIndexOf("/") + 1));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => new Response(face(url))),
    );
    const vfs = await loadRobotoVfs();
    // toEqual walks each ~150 KB face byte by byte, past the timeout on a busy runner.
    for (const [name, file] of Object.entries(vfs)) {
      const { data } = file as { data: Uint8Array };
      expect(Buffer.from(robotoFace(name)).equals(data)).toBe(true);
    }
  });

  it("reads the fonts from the app's own origin, never the network", async () => {
    const fetch = vi.fn(async (_url: string) => fontResponse());
    vi.stubGlobal("fetch", fetch);
    await loadRobotoVfs();

    const origin = "https://app.invalid";
    expect(fetch).toHaveBeenCalledTimes(4);
    for (const [url] of fetch.mock.calls) {
      expect(new URL(url, `${origin}/`).origin).toBe(origin);
      expect(url).toMatch(/Roboto-\w+\.ttf$/);
    }
  });

  it("rejects when a font cannot be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    await expect(loadRobotoVfs()).rejects.toThrow(/404/);
  });

  it("rejects a response that is not a TrueType font", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<!doctype html>")),
    );
    await expect(loadRobotoVfs()).rejects.toThrow(/is not a TrueType font/);
  });

  it("rejects an empty response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Uint8Array())),
    );
    await expect(loadRobotoVfs()).rejects.toThrow(/is not a TrueType font/);
  });
});
