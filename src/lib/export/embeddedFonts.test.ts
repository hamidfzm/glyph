import { describe, expect, it, vi } from "vitest";
import { bytesToBase64 } from "@/lib/base64";
import { embeddedFontFamily, embeddedFontsReady } from "./embeddedFonts";
import { loadPdfEngine } from "./pdfEngine";

vi.mock("@/lib/export/pdfFonts", () => import("@/test/robotoVfs"));

const registeredFonts = async () => (await loadPdfEngine()).fonts;

const font = (...bytes: number[]) => bytesToBase64(new Uint8Array(bytes));

describe("embeddedFontFamily", () => {
  it("registers a font with pdfmake under the family it returns, in every style slot", async () => {
    const family = embeddedFontFamily(font(0, 1, 0, 0, 1));
    await embeddedFontsReady();
    expect((await registeredFonts())[family]).toEqual({
      normal: family,
      bold: family,
      italics: family,
      bolditalics: family,
    });
  });

  it("returns one family for the same data and another for different data", () => {
    const data = font(0, 1, 0, 0, 2);
    expect(embeddedFontFamily(data)).toBe(embeddedFontFamily(data));
    expect(embeddedFontFamily(font(0, 1, 0, 0, 3))).not.toBe(embeddedFontFamily(data));
  });

  it("leaves a font it cannot unpack unregistered, so its text keeps the default font", async () => {
    // A WOFF2 signature on six bytes: no header behind it.
    const family = embeddedFontFamily(font(0x77, 0x4f, 0x46, 0x32, 0, 0));
    await embeddedFontsReady();
    expect((await registeredFonts())[family]).toBeUndefined();
  });

  it("leaves data that is not base64 unregistered", async () => {
    const family = embeddedFontFamily("not base64!");
    await embeddedFontsReady();
    expect((await registeredFonts())[family]).toBeUndefined();
  });

  it("stops registering once the session's fonts reach their total size budget", async () => {
    // TrueType-tagged data passes through unpacked: 40 MiB fits once, not twice.
    const large = (last: number) => {
      const bytes = new Uint8Array(40 * 1024 * 1024);
      bytes.set([0, 1, 0, 0, last]);
      return bytesToBase64(bytes);
    };
    const first = embeddedFontFamily(large(1));
    const second = embeddedFontFamily(large(2));
    await embeddedFontsReady();
    const fonts = await registeredFonts();
    expect(fonts[first]).toBeDefined();
    expect(fonts[second]).toBeUndefined();
  });
});
