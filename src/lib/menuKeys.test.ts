import { describe, expect, it } from "vitest";
import { menuKeyTarget } from "./menuKeys";

const labels = ["Open…", "Print…", "Export", "Plugins…"];

describe("menuKeyTarget", () => {
  it.each([
    ["ArrowDown", -1, 0],
    ["ArrowDown", 3, 0],
    ["ArrowUp", -1, 3],
    ["ArrowUp", 0, 3],
    ["ArrowUp", 2, 1],
    ["Home", 2, 0],
    ["End", 0, 3],
  ])("%s from %i goes to %i", (key, current, target) => {
    expect(menuKeyTarget(key, labels, current)).toBe(target);
  });

  it("finds the next row starting with a letter, around the end", () => {
    expect(menuKeyTarget("p", labels, -1)).toBe(1);
    expect(menuKeyTarget("P", labels, 1)).toBe(3);
    expect(menuKeyTarget("p", labels, 3)).toBe(1);
    expect(menuKeyTarget("ذ", ["چاپ", "ذخیره"], 0)).toBe(1);
  });

  it("leaves every other key alone", () => {
    for (const key of [" ", "Enter", "Tab", "Escape", "z"]) {
      expect(menuKeyTarget(key, labels, 0)).toBeNull();
    }
    expect(menuKeyTarget("ArrowDown", [], -1)).toBeNull();
  });
});
