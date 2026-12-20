import { describe, expect, it } from "vitest";
import { svgMaskUrl } from "./svgMask";

describe("svgMaskUrl", () => {
  it("wraps the markup in a data URL that decodes back to it", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14"><path d="M1 1"/></svg>';
    const url = svgMaskUrl(svg);
    const encoded = url.slice('url("data:image/svg+xml,'.length, -'")'.length);
    expect(url.startsWith('url("data:image/svg+xml,')).toBe(true);
    expect(decodeURIComponent(encoded)).toBe(svg);
  });

  it("drops half of a character pair instead of throwing while the app renders", () => {
    const [high, low] = [String.fromCharCode(0xd83d), String.fromCharCode(0xde00)];
    expect(svgMaskUrl(`<svg>${high}</svg>`)).toBe(svgMaskUrl("<svg></svg>"));
    expect(svgMaskUrl(`${low}<svg/>`)).toBe(svgMaskUrl("<svg/>"));
    expect(decodeURIComponent(svgMaskUrl(high + low))).toContain(high + low);
  });

  it("leaves nothing that could close the url() or the quotes around it", () => {
    const hostile = '"); background: url(https://evil.example/x) ("\\\n<svg/>';
    const encoded = svgMaskUrl(hostile).slice('url("'.length, -'")'.length);
    expect(encoded).not.toMatch(/["\\\n<> ]/);
  });
});
