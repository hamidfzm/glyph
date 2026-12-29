import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppSurfaces, appServices } from "@/test/appServices";
import { CanvasEditor } from "./CanvasEditor";
import { lastData, nodesOf, oneText, stageOf, withEdge } from "./testBoards";
import { boardRenderer } from "./testHost";

const render = boardRenderer(appServices, AppSurfaces);

const selectFirstNode = (container: HTMLElement) => {
  fireEvent.pointerDown(nodesOf(container)[0], { clientX: 0, clientY: 0, button: 0 });
  fireEvent.pointerUp(stageOf(container), { clientX: 0, clientY: 0 });
  expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
};

const renderBesideRow = (onChange: () => boolean) =>
  render(
    <>
      <button type="button">notes.md</button>
      <CanvasEditor content={oneText} onChange={onChange} />
    </>,
  );

// Delete and Backspace are heard on the document, so the board must tell its
// own keys from those meant for the rest of the app.
describe("CanvasEditor Delete and Backspace scope", () => {
  it("leaves the selection alone when the key comes from a control outside the board", () => {
    const onChange = vi.fn();
    const { container } = renderBesideRow(onChange);
    selectFirstNode(container);
    const row = screen.getByRole("button", { name: "notes.md" });
    row.focus();
    fireEvent.keyDown(row, { key: "Backspace" });
    fireEvent.keyDown(row, { key: "Delete" });
    expect(onChange).not.toHaveBeenCalled();
    expect(nodesOf(container)).toHaveLength(1);
  });

  // WebKit focuses no button on click, so the key then comes from <body>.
  it("leaves the selection alone after a press outside the board left focus on body", () => {
    const onChange = vi.fn();
    const { container } = renderBesideRow(onChange);
    selectFirstNode(container);
    fireEvent.pointerDown(screen.getByRole("button", { name: "notes.md" }), { button: 0 });
    fireEvent.keyDown(document.body, { key: "Backspace" });
    expect(onChange).not.toHaveBeenCalled();
    expect(nodesOf(container)).toHaveLength(1);
  });

  it("deletes the selection when focus is on the board's own toolbar", () => {
    const onChange = vi.fn();
    const { container } = render(<CanvasEditor content={oneText} onChange={onChange} />);
    selectFirstNode(container);
    const swatch = screen.getByLabelText("Color 3");
    swatch.focus();
    fireEvent.keyDown(swatch, { key: "Delete" });
    expect(lastData(onChange).nodes).toHaveLength(0);
  });

  it("deletes the selection after a press in the board's own menu", () => {
    const onChange = vi.fn();
    const { container } = render(<CanvasEditor content={oneText} onChange={onChange} />);
    selectFirstNode(container);
    fireEvent.contextMenu(nodesOf(container)[0]);
    fireEvent.pointerDown(screen.getByRole("menuitem", { name: "Edit text" }), { button: 0 });
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(lastData(onChange).nodes).toHaveLength(0);
  });

  it("is not held by a dialog that is closing", () => {
    const onChange = vi.fn();
    const { container } = render(
      <>
        <div role="dialog" aria-modal="true" aria-label="Command palette" inert />
        <CanvasEditor content={oneText} onChange={onChange} />
      </>,
    );
    selectFirstNode(container);
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(lastData(onChange).nodes).toHaveLength(0);
  });

  it("keeps Backspace in the edge label editor", () => {
    const onChange = vi.fn();
    const { container } = render(<CanvasEditor content={withEdge} onChange={onChange} />);
    fireEvent.doubleClick(container.querySelector(".glyph-canvas-edge-hit") as Element);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Edge label" }), { key: "Backspace" });
    expect(onChange).not.toHaveBeenCalled();
    expect(container.querySelector(".glyph-canvas-edge-hit")).toBeTruthy();
  });
});
