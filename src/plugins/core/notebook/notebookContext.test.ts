import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useNotebookHost } from "./notebookContext";

describe("useNotebookHost", () => {
  it("throws outside a notebook, rather than draw a cell with no app behind it", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useNotebookHost())).toThrow("outside its notebook");
  });
});
