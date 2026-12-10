import { describe, expect, it } from "vitest";
import { acceptsArguments, keyValues } from "./driverInput";

describe("driver input", () => {
  // An inherited name such as toString passed as a command (review of #1130).
  it("takes only its own commands, each with the arguments it needs", () => {
    expect(acceptsArguments("start", 0)).toBe(true);
    expect(acceptsArguments("start", 3)).toBe(true);
    expect(acceptsArguments("type", 2)).toBe(true);
    expect(acceptsArguments("type", 1)).toBe(false);
    expect(acceptsArguments("stop", 1)).toBe(false);
    for (const command of ["toString", "constructor", "hasOwnProperty", "bogus", undefined]) {
      expect(acceptsArguments(command, 1)).toBe(false);
    }
  });

  it("turns a key combo into WebDriver key values", () => {
    expect(keyValues("Control+k")).toEqual(["\uE009", "k"]);
    expect(() => keyValues("Bogus+x")).toThrow('Unknown key "Bogus"');
    expect(() => keyValues("toString")).toThrow('Unknown key "toString"');
  });
});
