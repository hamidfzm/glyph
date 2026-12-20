import { describe, expect, it } from "vitest";
import { Reader } from "./fontReader";

describe("Reader", () => {
  it("reads 255UInt16 in each of its forms", () => {
    const r = new Reader(new Uint8Array([7, 255, 10, 254, 10, 253, 0x12, 0x34]));
    expect([r.u255(), r.u255(), r.u255(), r.u255()]).toEqual([7, 263, 516, 0x1234]);
  });

  it("refuses a base128 number past 32 bits", () => {
    const r = new Reader(new Uint8Array([0x90, 0x80, 0x80, 0x80, 0x00]));
    expect(() => r.base128()).toThrow("overflows");
  });

  it("refuses to read past the end", () => {
    const r = new Reader(new Uint8Array([1]));
    expect(() => r.u16()).toThrow(RangeError);
    expect(() => r.slice(2)).toThrow("out of bounds");
  });
});
