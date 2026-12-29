import { describe, expect, it } from "vitest";
import { isExternalLink } from "@/plugins/core/canvas/externalLink";
import { isExternalLinkUrl } from "./externalLink";

// The canvas core plugin keeps a copy, since a plugin cannot import the app.
describe.each([
  ["the app", isExternalLinkUrl],
  ["the canvas plugin", isExternalLink],
])("external links as %s sees them", (_, isExternal) => {
  it("accepts the schemes the opener allows", () => {
    for (const url of ["https://a.test", "HTTP://a.test", " mailto:x@a.test", "tel:+1"]) {
      expect(isExternal(url), url).toBe(true);
    }
  });

  it("refuses anything else", () => {
    for (const url of [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "obsidian://x",
      "../a.md",
      "",
    ]) {
      expect(isExternal(url), url).toBe(false);
    }
  });
});
