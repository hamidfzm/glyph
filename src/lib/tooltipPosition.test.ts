import { describe, expect, it } from "vitest";
import { tooltipPosition } from "./tooltipPosition";

const view = { width: 1000, height: 600 };
const tip = { width: 100, height: 24 };

describe("tooltipPosition", () => {
  it("centers under the button", () => {
    expect(tooltipPosition(new DOMRect(500, 50, 30, 30), tip, view)).toEqual({
      left: 465,
      top: 86,
    });
  });

  it("goes over a button at the bottom of the window", () => {
    expect(tooltipPosition(new DOMRect(500, 565, 30, 30), tip, view).top).toBe(535);
  });

  it("stays inside the window at either side", () => {
    expect(tooltipPosition(new DOMRect(0, 50, 30, 30), tip, view).left).toBe(6);
    expect(tooltipPosition(new DOMRect(970, 50, 30, 30), tip, view).left).toBe(894);
  });

  it("goes below the row its button is in", () => {
    const top = (y: number) => tooltipPosition(new DOMRect(500, y, 16, 16), tip, view, 40).top;
    expect(top(12)).toBe(46);
    expect(top(60)).toBe(82);
  });

  it("sits beside a tall strip, on the side that has room", () => {
    expect(tooltipPosition(new DOMRect(0, 0, 28, 600), tip, view)).toEqual({ left: 34, top: 288 });
    expect(tooltipPosition(new DOMRect(972, 0, 28, 600), tip, view)).toEqual({
      left: 866,
      top: 288,
    });
  });
});
