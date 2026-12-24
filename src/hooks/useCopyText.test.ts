import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCopyText } from "./useCopyText";

const writeText = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useCopyText", () => {
  it("reports the copy for two seconds", async () => {
    writeText.mockResolvedValue(undefined);
    const { result } = renderHook(() => useCopyText("choco upgrade glyph"));

    await act(async () => result.current.copy());
    expect(writeText).toHaveBeenCalledWith("choco upgrade glyph");
    expect(result.current.copied).toBe(true);

    act(() => vi.advanceTimersByTime(2000));
    expect(result.current.copied).toBe(false);
  });

  it("does not claim a copy the clipboard refused", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    const { result } = renderHook(() => useCopyText("choco upgrade glyph"));

    await act(async () => result.current.copy());
    expect(result.current.copied).toBe(false);
  });
});
