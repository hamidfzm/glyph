import { describe, expect, it } from "vitest";
import { menuPosition, submenuPosition } from "./menuPosition";

const viewport = { width: 1000, height: 600 };
const menu = { width: 200, height: 300 };

describe("menuPosition", () => {
  it("opens at the point, to its left when aligned right", () => {
    expect(menuPosition({ x: 300, y: 50 }, menu, viewport)).toEqual({ x: 300, y: 50 });
    expect(menuPosition({ x: 300, y: 50, alignRight: true }, menu, viewport).x).toBe(100);
  });

  it("stays on screen at every edge", () => {
    expect(menuPosition({ x: 990, y: 590 }, menu, viewport)).toEqual({ x: 796, y: 296 });
    expect(menuPosition({ x: 10, y: -20, alignRight: true }, menu, viewport)).toEqual({
      x: 4,
      y: 4,
    });
  });

  it("keeps the top of a menu taller than the window in view", () => {
    expect(menuPosition({ x: 10, y: 50 }, { width: 200, height: 900 }, viewport).y).toBe(4);
  });
});

describe("submenuPosition", () => {
  const row = { left: 400, right: 600, top: 100 };

  it("opens after the row in the reading direction", () => {
    expect(submenuPosition(row, menu, viewport, false)).toEqual({ x: 604, y: 95 });
    expect(submenuPosition(row, menu, viewport, true)).toEqual({ x: 196, y: 95 });
  });

  it("opens on the other side when the first has no room", () => {
    expect(submenuPosition({ ...row, left: 700, right: 900 }, menu, viewport, false).x).toBe(496);
    expect(submenuPosition({ ...row, left: 100, right: 300 }, menu, viewport, true).x).toBe(304);
  });

  it("stays on screen when neither side has room", () => {
    const narrow = { width: 300, height: 600 };
    const wideRow = { left: 50, right: 250, top: 100 };
    expect(submenuPosition(wideRow, menu, narrow, false).x).toBe(96);
    expect(submenuPosition(wideRow, menu, narrow, true).x).toBe(4);
  });

  it("moves up rather than off the bottom", () => {
    expect(submenuPosition({ ...row, top: 500 }, menu, viewport, false).y).toBe(296);
  });
});
