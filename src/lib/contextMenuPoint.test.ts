import type { MouseEvent } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contextMenuPoint } from "./contextMenuPoint";

function eventAt(clientX: number, clientY: number, button = 2, pointerType?: string): MouseEvent {
  const currentTarget = {
    getBoundingClientRect: () => ({ left: 8, right: 248, bottom: 34 }),
  };
  const nativeEvent = { pointerType };
  return { clientX, clientY, button, nativeEvent, currentTarget } as unknown as MouseEvent;
}

describe("contextMenuPoint", () => {
  afterEach(() => {
    document.documentElement.dir = "";
  });

  it("opens at the pointer", () => {
    expect(contextMenuPoint(eventAt(120, 30))).toEqual({ x: 120, y: 30, alignRight: false });
  });

  it("takes a pointer on one viewport edge as a pointer", () => {
    expect(contextMenuPoint(eventAt(0, 30))).toMatchObject({ x: 0, y: 30 });
    expect(contextMenuPoint(eventAt(120, 0))).toMatchObject({ x: 120, y: 0 });
  });

  it("opens below the left edge of the element for the keyboard", () => {
    const below = { x: 8, y: 34, alignRight: false };
    // WebKit's event, then Chromium's.
    expect(contextMenuPoint(eventAt(0, 0, 0))).toEqual(below);
    expect(contextMenuPoint(eventAt(128, 20, -1, "mouse"))).toEqual(below);
  });

  it("opens at the finger or pen of a long press, which has no button either", () => {
    const at = { x: 128, y: 20, alignRight: false };
    expect(contextMenuPoint(eventAt(128, 20, -1, "touch"))).toEqual(at);
    expect(contextMenuPoint(eventAt(128, 20, -1, "pen"))).toEqual(at);
  });

  describe("in a right-to-left locale", () => {
    beforeEach(() => {
      document.documentElement.dir = "rtl";
    });

    it("puts the menu's right edge at the pointer", () => {
      expect(contextMenuPoint(eventAt(120, 30))).toEqual({ x: 120, y: 30, alignRight: true });
    });

    it("puts the menu's right edge at the element's for the keyboard", () => {
      expect(contextMenuPoint(eventAt(0, 0))).toEqual({ x: 248, y: 34, alignRight: true });
    });
  });
});
