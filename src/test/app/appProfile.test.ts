import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isAppProfile } from "./appProfile";

describe("isAppProfile", () => {
  // `stop` deleted whatever folder a planted state file named (review of #1130).
  it("accepts only a smoke profile directly in the temp folder", () => {
    expect(isAppProfile(path.join(os.tmpdir(), "glyph-smoke-AbC123"))).toBe(true);
    for (const dir of [
      path.join(os.tmpdir(), "glyph-smoke-x", "..", "..", "home"),
      path.join(os.tmpdir(), "other"),
      path.join(os.tmpdir(), "nested", "glyph-smoke-x"),
      os.homedir(),
      "",
      undefined,
    ]) {
      expect(isAppProfile(dir)).toBe(false);
    }
  });
});
