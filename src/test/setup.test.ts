import { describe, expect, it } from "vitest";

describe("test setup", () => {
  // Under a commit hook these name the checkout being committed (see setup.ts).
  it("leaves git no GIT_ variable that would point it away from the folder it runs in", () => {
    expect(Object.keys(process.env).filter((name) => name.startsWith("GIT_"))).toEqual([]);
  });
});
