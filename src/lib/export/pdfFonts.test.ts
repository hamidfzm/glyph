import pdfMake from "pdfmake/build/pdfmake";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadRobotoVfs } from "./pdfFonts";

const fontResponse = () => new Response(new Uint8Array([1, 2, 3]));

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
    expect(vfs["Roboto-Regular.ttf"]).toEqual({ data: new Uint8Array([1, 2, 3]) });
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
});
