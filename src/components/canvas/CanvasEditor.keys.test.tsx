import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CanvasEditor } from "@/components/canvas/CanvasEditor";
import { lastData, nodesOf, oneText, stageOf, withEdge } from "@/test/fixtures/canvas";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const selectFirstNode = (container: HTMLElement) => {
  fireEvent.pointerDown(nodesOf(container)[0], { clientX: 0, clientY: 0, button: 0 });
  fireEvent.pointerUp(stageOf(container), { clientX: 0, clientY: 0 });
};

// Delete and Backspace are bound on the document, so the board must tell its
// own keys from those meant for the rest of the app.
describe("CanvasEditor Delete and Backspace scope", () => {
  it("leaves the selection alone when the key comes from a control outside the board", () => {
    const onChange = vi.fn();
    const { container } = render(
      <>
        <button type="button">notes.md</button>
        <CanvasEditor content={oneText} onChange={onChange} />
      </>,
    );
    selectFirstNode(container);
    const row = screen.getByRole("button", { name: "notes.md" });
    row.focus();
    fireEvent.keyDown(row, { key: "Backspace" });
    fireEvent.keyDown(row, { key: "Delete" });
    expect(onChange).not.toHaveBeenCalled();
    expect(nodesOf(container)).toHaveLength(1);
  });

  it("deletes the selection when focus is on the board's own toolbar", () => {
    const onChange = vi.fn();
    const { container } = render(<CanvasEditor content={oneText} onChange={onChange} />);
    selectFirstNode(container);
    const swatch = screen.getByLabelText("Color 3");
    fireEvent.click(swatch);
    swatch.focus();
    fireEvent.keyDown(swatch, { key: "Delete" });
    expect(lastData(onChange).nodes).toHaveLength(0);
  });

  it("keeps Backspace in the edge label editor", () => {
    const onChange = vi.fn();
    const { container } = render(<CanvasEditor content={withEdge} onChange={onChange} />);
    fireEvent.doubleClick(container.querySelector(".glyph-canvas-edge-hit") as Element);
    const input = container.querySelector(".glyph-canvas-edge-label-editor") as HTMLInputElement;
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(onChange).not.toHaveBeenCalled();
    expect(container.querySelector(".glyph-canvas-edge-hit")).toBeTruthy();
  });
});
