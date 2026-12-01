import { describe, expect, it } from "vitest";
import { scrollTopAfterKey } from "./scrollKeys";

const region = { scrollTop: 1000, clientHeight: 500, scrollHeight: 2500 };

describe("scrollTopAfterKey", () => {
  it.each([
    ["ArrowUp", 960],
    ["ArrowDown", 1040],
    ["PageUp", 550],
    ["PageDown", 1450],
    [" ", 1450],
    ["Home", 0],
    ["End", 2500],
  ])("scrolls on %s", (key, scrollTop) => {
    expect(scrollTopAfterKey(key, region)).toBe(scrollTop);
  });

  it("keeps Page keys going forward in a region shorter than a line", () => {
    const short = { scrollTop: 100, clientHeight: 20, scrollHeight: 500 };
    expect(scrollTopAfterKey("PageDown", short)).toBeGreaterThan(100);
    expect(scrollTopAfterKey("PageUp", short)).toBeLessThan(100);
  });

  it.each(["Tab", "Enter", "ArrowLeft", "a"])("scrolls nothing on %j", (key) => {
    expect(scrollTopAfterKey(key, region)).toBeNull();
  });
});
