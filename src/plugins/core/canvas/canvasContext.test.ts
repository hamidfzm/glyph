import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useCanvasHost } from "./canvasContext";

it("refuses to draw a part of a board outside the board", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() => renderHook(() => useCanvasHost())).toThrow("outside its board");
});
